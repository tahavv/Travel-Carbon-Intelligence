"""Worker commands.
  python -m ingestion.cli extract <file> --source-id ID --publisher P --title T [--out DIR]
      parse -> extract -> validate -> draft package + report, from a local file (no database).
  python -m ingestion.cli once
      claim one queued run from Postgres, fetch the original from object storage, run the pipeline, store artifacts.
Needs LLM_PROVIDER, LLM_API_KEY, LLM_MODEL (see extraction/llm_client.py). LLM_CROSSCHECK_* enables a second model."""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path

from drafts.draft_package import review_report
from extraction.llm_client import LlmError, client_from_env
from ingestion.pipeline import http_fetch, make_pipeline, run_on_file
from ingestion.source import SourceFile


def _second():
    return client_from_env(prefix="LLM_CROSSCHECK") if os.environ.get("LLM_CROSSCHECK_PROVIDER") else None


def cmd_extract(a) -> int:
    path = Path(a.file)
    src = SourceFile.from_path(path, source_id=a.source_id, publisher=a.publisher, title=a.title)
    client = client_from_env()
    draft, package = run_on_file(path, src, client, _second())
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "draft.json").write_text(json.dumps({"draft": draft.to_json_dict(), "package": package}, indent=2), encoding="utf-8")
    (out / "report.md").write_text(review_report(draft), encoding="utf-8")
    blockers = sum(f.severity == "blocker" for f in draft.validation_flags)
    print(f"{client.provider}/{client.model}: {len(draft.candidates)} candidates, {blockers} blockers -> {out}")
    return 0


class _HttpPut:
    def __init__(self, endpoint: str, bucket: str) -> None:
        self.endpoint, self.bucket = endpoint, bucket

    def put(self, key: str, data: bytes) -> None:
        req = urllib.request.Request(f"{self.endpoint}/{self.bucket}/{key}", data, method="PUT")
        urllib.request.urlopen(req, timeout=60).close()  # noqa: S310 - operator-set endpoint


def cmd_once(_a) -> int:
    import psycopg

    from ingestion.pg_store import PgStore
    from ingestion.runner import run_once

    endpoint, bucket = os.environ.get("S3_ENDPOINT", "http://localhost:8333"), os.environ.get("S3_BUCKET", "source-documents")
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as conn:
        pipeline = make_pipeline(conn, http_fetch(endpoint, bucket), client_from_env(), _second())
        did = run_once(PgStore(conn), _HttpPut(endpoint, bucket), pipeline)
    print("processed one run" if did else "queue empty")
    return 0


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="ingestion.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("extract")
    e.add_argument("file"); e.add_argument("--source-id", required=True); e.add_argument("--publisher", required=True)
    e.add_argument("--title", required=True); e.add_argument("--out", default="out")
    e.set_defaults(fn=cmd_extract)
    sub.add_parser("once").set_defaults(fn=cmd_once)
    a = p.parse_args(argv)
    try:
        return a.fn(a)
    except LlmError as ex:
        print(f"LLM error: {ex}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
