"""Full worker flow for one run: source row -> original from object storage -> parse -> extract -> validate
-> (optional cross-check) -> registry draft package. Never publishes."""
from __future__ import annotations

import tempfile
import urllib.request
from pathlib import Path
from typing import Callable

from drafts.draft_package import build_package
from evidence.normalize import Block, normalize_pdf, normalize_spreadsheet_rows
from extraction.extract import extract
from extraction.llm_client import LlmClient
from extraction.schema import ExtractionDraft
from ingestion.runner import QueuedRun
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


def parse(path: Path) -> list[Block]:
    if path.suffix.lower() == ".pdf":
        blocks, unread = normalize_pdf(path)
        if unread:
            raise RuntimeError(f"Pages {unread} are scanned and no OCR backend is configured")
        return blocks
    return normalize_spreadsheet_rows(path)


def run_on_file(path: Path, source: SourceFile, client: LlmClient, second: LlmClient | None = None,
                run_id: str | None = None, max_blocks: int = 400) -> tuple[ExtractionDraft, dict]:
    blocks = parse(path)
    if len(blocks) > max_blocks:
        # shortcut: no segmentation yet (research stage "segment"); refuse instead of silently truncating.
        raise RuntimeError(f"{len(blocks)} blocks exceeds the {max_blocks}-block limit: split the source first")
    draft = validate(extract(blocks, source, client, run_id))
    if second is not None:
        draft = cross_check(draft, blocks, second)
    return draft, build_package(draft, source, source.source_id, "draft-1")


def make_pipeline(conn, fetch: Fetch, client: LlmClient, second: LlmClient | None = None):
    def pipeline(run: QueuedRun):
        row = conn.execute(
            "SELECT publisher, title, object_key, checksum_sha256, media_type, source_url, license_review_status "
            "FROM source_documents WHERE id = %s", (run.source_id,)).fetchone()
        if row is None:
            raise RuntimeError("Unknown source document")
        pub, title, key, sha, media, url, lic = row
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / f"source.{media}"
            path.write_bytes(fetch(key))
            src = SourceFile(source_id=sha[:12], publisher=pub, title=title, path=path, media_type=media,
                             checksum_sha256=sha, source_url=url, license_review_status=lic)
            if SourceFile.from_path(path, source_id="x", publisher="x", title="x").checksum_sha256 != sha:
                raise RuntimeError("Stored original does not match its recorded checksum")
            return run_on_file(path, src, client, second, run.id)

    return pipeline
