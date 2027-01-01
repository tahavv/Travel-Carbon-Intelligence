"""Worker run loop: poll queued extraction runs, run the pipeline, write artifacts. Never publishes.

Every run is reported stage by stage (upload, parse, extract, validate, draft) through a Reporter so the
admin console can show it live (specs/003-admin-pipeline-console/contracts/worker-stage-reporting.md)."""
from __future__ import annotations

import json
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any, Callable, Iterator, Protocol

from drafts.draft_package import review_report
from extraction.schema import ExtractionDraft
from validation import has_blockers

STAGES = ("parse", "extract", "validate", "draft")  # upload is written at claim time


@dataclass
class QueuedRun:
    id: str
    source_id: str
    settings: dict[str, Any] = field(default_factory=dict)  # snapshot: model, prompt_version, ocr_enabled


class Cancelled(Exception):
    """An admin asked to cancel; raised between stages and handled by run_once."""


class RunStore(Protocol):
    def claim_next(self) -> QueuedRun | None: ...
    def finish(self, run_id: str, status: str, output_key: str | None, report_key: str | None,
               flags: list[dict], error: str | None, model: dict | None = None) -> None: ...


class Reporter(Protocol):
    def stage_start(self, run_id: str, stage: str) -> None: ...
    def stage_end(self, run_id: str, stage: str, status: str, details: dict) -> None: ...
    def log(self, run_id: str, stage: str, level: str, message: str) -> None: ...
    def cancel_requested(self, run_id: str) -> bool: ...


class ArtifactStorage(Protocol):
    def put(self, key: str, data: bytes) -> None: ...


class StageReporter:
    """Per-run helper: cancel check before each stage, stage rows, logs, and skipping what never ran."""

    def __init__(self, store: Any, run_id: str) -> None:
        self.store, self.run_id = store, run_id
        self.started: set[str] = set()
        self.failed: str | None = None
        self.current: str | None = None

    def log(self, stage: str, message: str, level: str = "info") -> None:
        if hasattr(self.store, "log"):
            self.store.log(self.run_id, stage, level, message)

    def check_cancel(self) -> None:
        if hasattr(self.store, "cancel_requested") and self.store.cancel_requested(self.run_id):
            raise Cancelled()

    def progress(self, stage: str, details: dict) -> None:
        """Live details of the running stage (e.g. chunk i/N); the final details still replace them at stage end."""
        if hasattr(self.store, "stage_progress"):
            self.store.stage_progress(self.run_id, stage, details)

    @contextmanager
    def stage(self, name: str) -> Iterator[dict]:
        if hasattr(self.store, "cancel_requested") and self.store.cancel_requested(self.run_id):
            raise Cancelled()
        self.current = name
        self.started.add(name)
        if hasattr(self.store, "stage_start"):
            self.store.stage_start(self.run_id, name)
        details: dict = {}
        try:
            yield details
        except Exception as e:
            self.failed = name
            self.log(name, f"{type(e).__name__}: {e}"[:500], "error")
            if hasattr(self.store, "stage_end"):
                self.store.stage_end(self.run_id, name, "failed", {"error": f"{type(e).__name__}: {e}"[:500]})
            raise
        if hasattr(self.store, "stage_end"):
            self.store.stage_end(self.run_id, name, "succeeded", details)

    def skip_remaining(self, error: str | None = None) -> None:
        """Mark stages that never ran as skipped. An error outside any stage fails the first pending one."""
        pending = [s for s in STAGES if s not in self.started]
        if error and self.failed is None and pending:
            first, pending = pending[0], pending[1:]
            self.failed = first
            if hasattr(self.store, "stage_end"):
                self.store.stage_end(self.run_id, first, "failed", {"error": error})
        for s in pending:
            if hasattr(self.store, "stage_end"):
                self.store.stage_end(self.run_id, s, "skipped", {})


# Returns (validated draft, registry draft package). Receives the run and its StageReporter.
Pipeline = Callable[[QueuedRun, StageReporter], tuple[ExtractionDraft, dict]]


def run_once(store: RunStore, storage: ArtifactStorage, pipeline: Pipeline) -> bool:
    """Process one queued run. Returns False when the queue is empty. Final status is `review`, `failed` or
    `cancelled`, never `approved`: approval belongs to the review gate."""
    run = store.claim_next()
    if run is None:
        return False
    rep = StageReporter(store, run.id)
    try:
        draft, package = pipeline(run, rep)
        out_key, rep_key = f"extractions/{run.id}/draft.json", f"extractions/{run.id}/report.md"
        with rep.stage("draft") as details:
            storage.put(out_key, json.dumps({"draft": draft.to_json_dict(), "package": package}, indent=2).encode())
            storage.put(rep_key, review_report(draft).encode())
            details.update({"output_key": out_key, "report_key": rep_key, "candidates": len(draft.candidates)})
            rep.log("draft", f"draft stored: {len(draft.candidates)} candidates")
        flags = [f.model_dump(exclude_none=True) for f in draft.validation_flags]
        r = draft.run
        model = {"provider": r.model_provider, "name": r.model_name, "prompt": r.prompt_version, "parser": r.parser_version}
        store.finish(run.id, "review", out_key, rep_key, flags,
                     None if not has_blockers(draft) else "Blocking validation flags: see report", model)
    except Cancelled:
        rep.log(rep.current or "parse", "cancelled by request")
        rep.skip_remaining()
        store.finish(run.id, "cancelled", None, None, [], None)
    except Exception as e:  # noqa: BLE001 - the run must end in a recorded state
        msg = f"{type(e).__name__}: {e}"[:500]
        rep.skip_remaining(msg)
        store.finish(run.id, "failed", None, None, [], msg)
    return True
