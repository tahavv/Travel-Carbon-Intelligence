"""Full worker flow for one run: source row -> original from object storage -> parse -> extract -> validate
-> (optional cross-check) -> registry draft package. Never publishes. Each stage is reported through a
StageReporter (see ingestion/runner.py) so the admin console can show it."""
from __future__ import annotations

import contextlib
import tempfile
import urllib.request
from pathlib import Path
from typing import Callable

from drafts.draft_package import build_package
from evidence.normalize import Block, normalize_pdf, normalize_spreadsheet_rows
from extraction.extract import extract
from extraction.llm_client import CallLog, LlmClient, ObjectTracingClient
from extraction.schema import ExtractionDraft
from ingestion.runner import QueuedRun, StageReporter
from ingestion.source import SourceFile
from validation import validate
from validation.cross_check import cross_check

Fetch = Callable[[str], bytes]  # object_key -> bytes


def http_fetch(endpoint: str, bucket: str) -> Fetch:
    def fetch(key: str) -> bytes:
        k = key.removeprefix(f"{bucket}/")
        with urllib.request.urlopen(f"{endpoint}/{bucket}/{k}", timeout=60) as r:  # noqa: S310 - operator-set endpoint
            return r.read()

    return fetch


def parse_document(path: Path, ocr_enabled: bool = False) -> tuple[list[Block], dict]:
    """Blocks plus the parse-stage details: { blocks, ocr_pages, unread_pages }."""
    if path.suffix.lower() == ".pdf":
        ocr = None
        if ocr_enabled:
            from parsers.ocr import TesseractBackend  # noqa: PLC0415 - optional dependency

            ocr = TesseractBackend()
        blocks, unread = normalize_pdf(path, ocr)
        if unread:
            raise RuntimeError(f"Pages {unread} are scanned and no OCR backend is configured")
        return blocks, {"blocks": len(blocks), "ocr_pages": sum(1 for b in blocks if b.ocr), "unread_pages": unread}
    blocks = normalize_spreadsheet_rows(path)
    return blocks, {"blocks": len(blocks), "ocr_pages": 0, "unread_pages": []}


def parse(path: Path) -> list[Block]:
    return parse_document(path)[0]


def run_on_file(path: Path, source: SourceFile, client: LlmClient, second: LlmClient | None = None,
                run_id: str | None = None, max_blocks: int = 400, rep: StageReporter | None = None,
                settings: dict | None = None, calls: CallLog | None = None) -> tuple[ExtractionDraft, dict]:
    settings = settings or {}
    stage = (lambda n: rep.stage(n)) if rep else (lambda n: contextlib.nullcontext({}))
    log = rep.log if rep else (lambda *_a, **_k: None)

    with stage("parse") as d:
        blocks, info = parse_document(path, bool(settings.get("ocr_enabled")))
        if len(blocks) > max_blocks:
            # shortcut: no segmentation yet (research stage "segment"); refuse instead of silently truncating.
            raise RuntimeError(f"{len(blocks)} blocks exceeds the {max_blocks}-block limit: split the source first")
        d.update(info)
        log("parse", f"parsed {info['blocks']} blocks, {info['ocr_pages']} OCR page(s)")

    with stage("extract") as d:
        log("extract", f"calling {client.provider}/{client.model}, prompt {settings.get('prompt_version') or 'default'}")
        draft = extract(blocks, source, client, run_id, settings.get("prompt_version"))
        if second is not None:
            log("extract", f"cross-checking with {second.provider}/{second.model}")
            draft = cross_check(draft, blocks, second)
        d.update({"model_provider": draft.run.model_provider, "model_name": draft.run.model_name,
                  "prompt_version": draft.run.prompt_version, "calls": calls.calls if calls else []})
        log("extract", f"{len(draft.candidates)} candidate(s) extracted")

    with stage("validate") as d:
        draft = validate(draft)
        d["flags"] = [f.model_dump(exclude_none=True) for f in draft.validation_flags]
        blockers = sum(f.severity == "blocker" for f in draft.validation_flags)
        log("validate", f"{len(draft.validation_flags)} flag(s), {blockers} blocker(s)", "warning" if blockers else "info")

    return draft, build_package(draft, source, source.source_id, "draft-1")


def make_pipeline(conn, fetch: Fetch, client, second=None, put: Callable[[str, bytes], None] | None = None):
    """`client`/`second` are LlmClients or factories (settings -> client) so each run can pick its own model.
    With `put`, every model call is stored as extractions/<run>/llm/NNN-request|response.json."""

    def pipeline(run: QueuedRun, rep: StageReporter | None = None):
        row = conn.execute(
            "SELECT publisher, title, object_key, checksum_sha256, media_type, source_url, license_review_status "
            "FROM source_documents WHERE id = %s", (run.source_id,)).fetchone()
        if row is None:
            raise RuntimeError("Unknown source document")
        pub, title, key, sha, media, url, lic = row
        calls = CallLog()
        primary = client(run.settings) if callable(client) else client
        sec = second(run.settings) if callable(second) else second
        if put is not None:
            primary = ObjectTracingClient(primary, put, run.id, calls, "primary")
            sec = ObjectTracingClient(sec, put, run.id, calls, "crosscheck") if sec is not None else None
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / f"source.{media}"
            path.write_bytes(fetch(key))
            src = SourceFile(source_id=sha[:12], publisher=pub, title=title, path=path, media_type=media,
                             checksum_sha256=sha, source_url=url, license_review_status=lic)
            if SourceFile.from_path(path, source_id="x", publisher="x", title="x").checksum_sha256 != sha:
                raise RuntimeError("Stored original does not match its recorded checksum")
            return run_on_file(path, src, primary, sec, run.id, rep=rep, settings=run.settings, calls=calls)

    return pipeline
