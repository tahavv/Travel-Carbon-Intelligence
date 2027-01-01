"""Worker run loop: poll queued extraction runs, run the pipeline, write artifacts. Never publishes."""
from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Callable, Protocol

from drafts.draft_package import build_package, review_report
from extraction.schema import ExtractionDraft
from validation import has_blockers


@dataclass
class QueuedRun:
    id: str
    source_id: str


class RunStore(Protocol):
    def claim_next(self) -> QueuedRun | None: ...
    def finish(self, run_id: str, status: str, output_key: str | None, report_key: str | None,
               flags: list[dict], error: str | None, model: dict | None = None) -> None: ...


class ArtifactStorage(Protocol):
    def put(self, key: str, data: bytes) -> None: ...


Pipeline = Callable[[QueuedRun], tuple[ExtractionDraft, dict]]  # returns (validated draft, registry draft package)


def run_once(store: RunStore, storage: ArtifactStorage, pipeline: Pipeline) -> bool:
    """Process one queued run. Returns False when the queue is empty. Final status is `review` or `failed`,
    never `approved`: approval belongs to the review gate."""
    run = store.claim_next()
    if run is None:
        return False
    try:
        draft, package = pipeline(run)
        out_key, rep_key = f"extractions/{run.id}/draft.json", f"extractions/{run.id}/report.md"
        storage.put(out_key, json.dumps({"draft": draft.to_json_dict(), "package": package}, indent=2).encode())
        storage.put(rep_key, review_report(draft).encode())
        flags = [f.model_dump(exclude_none=True) for f in draft.validation_flags]
        r = draft.run
        model = {"provider": r.model_provider, "name": r.model_name, "prompt": r.prompt_version, "parser": r.parser_version}
        store.finish(run.id, "review", out_key, rep_key, flags,
                     None if not has_blockers(draft) else "Blocking validation flags: see report", model)
    except Exception as e:  # noqa: BLE001 - the run must end in a recorded state
        store.finish(run.id, "failed", None, None, [], f"{type(e).__name__}: {e}"[:500])
    return True
