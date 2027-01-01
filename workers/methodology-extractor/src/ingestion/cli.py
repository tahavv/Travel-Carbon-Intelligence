"""Worker commands.
  python -m ingestion.cli extract <file> --source-id ID --publisher P --title T [--out DIR]
      parse -> extract -> validate -> draft package + report, from a local file (no database).
  python -m ingestion.cli once
      claim one queued run from Postgres, fetch the original from object storage, run the pipeline, store artifacts.
  python -m ingestion.cli loop
      poll Postgres until Ctrl+C: heartbeat (worker_heartbeats), claim queued runs one at a time up to
      pipeline_settings.max_parallel_runs, report stages and logs for the admin console. Sleeps 2 s when idle.
  python -m ingestion.cli blocks <file>
      print the numbered text blocks the model would receive. No LLM, no key: shows exactly what the parser sees.
  python -m ingestion.cli plan <file> [--topic kw1,kw2] [--model M] [--budget TOKENS] [--cross-check]
      dry run: blocks kept/dropped by the relevance pre-filter (per sheet and rule), chunk count, estimated tokens.
  python -m ingestion.cli excerpt <xlsx> --sheet NAME --rows 20-36 --out small.xlsx
      copy a row range of one sheet into a small workbook (same row numbers, so citations stay valid).
Needs LLM_PROVIDER, LLM_API_KEY, LLM_MODEL (see extraction/llm_client.py). LLM_CROSSCHECK_* enables a second model."""
from __future__ import annotations

import argparse
import json
import os
import socket
import sys
import threading
import time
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


def cmd_blocks(a) -> int:
    from extraction.extract import render_blocks
    from ingestion.pipeline import parse

    blocks = parse(Path(a.file))
    print(render_blocks(blocks))
    print(f"\n{len(blocks)} blocks (use `plan` to see what is kept and sent)", file=sys.stderr)
    return 0


def cmd_plan(a) -> int:
    """Dry run: pre-filter, chunking and token estimate. No model, no key, nothing is sent anywhere."""
    from ingestion.pipeline import describe_plan, parse_document
    from ingestion.plan import CostGuardError, build_plan

    blocks, info = parse_document(Path(a.file))
    settings = {"topic_keywords": [k for k in (a.topic or "").split(",") if k.strip()],
                **({"chunk_token_budget": a.budget} if a.budget else {})}
    plan = build_plan(blocks, settings, a.model, cross_check=a.cross_check)
    print(f"{a.file}: {info['blocks']} blocks parsed")
    print("\n".join(describe_plan(plan)))
    try:
        plan.guard()
        print("cost guard: ok")
    except CostGuardError as e:
        print(f"cost guard: WOULD FAIL - {e}")
    return 0


def cmd_excerpt(a) -> int:
    import openpyxl

    first, last = (int(x) for x in a.rows.split("-"))
    ws = openpyxl.load_workbook(a.file, read_only=True, data_only=True)[a.sheet]
    out = openpyxl.Workbook()
    dst = out.active
    dst.title = a.sheet
    for r, row in enumerate(ws.iter_rows(min_row=first, max_row=last, values_only=True), start=first):
        for c, v in enumerate(row, start=1):
            if v is not None:
                dst.cell(row=r, column=c, value=v)
    out.save(a.out)
    print(f"rows {first}-{last} of '{a.sheet}' -> {a.out}")
    return 0


class _HttpPut:
    def __init__(self, endpoint: str, bucket: str) -> None:
        self.endpoint, self.bucket = endpoint, bucket

    def put(self, key: str, data: bytes) -> None:
        req = urllib.request.Request(f"{self.endpoint}/{self.bucket}/{key}", data, method="PUT")
        urllib.request.urlopen(req, timeout=60).close()  # noqa: S310 - operator-set endpoint


def _env_pipeline(conn):
    from ingestion.pg_store import PgChunkCache

    endpoint, bucket = os.environ.get("S3_ENDPOINT", "http://localhost:8333"), os.environ.get("S3_BUCKET", "source-documents")
    storage = _HttpPut(endpoint, bucket)
    # A run's settings snapshot picks the model; the provider and key still come from the environment.
    primary = lambda s: client_from_env(model=s.get("model") or None)  # noqa: E731
    second = (lambda _s: client_from_env(prefix="LLM_CROSSCHECK")) if os.environ.get("LLM_CROSSCHECK_PROVIDER") else None
    return storage, make_pipeline(conn, http_fetch(endpoint, bucket), primary, second, put=storage.put, cache=PgChunkCache(conn))


def cmd_once(_a) -> int:
    import psycopg

    from ingestion.pg_store import PgStore
    from ingestion.runner import run_once

    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as conn:
        storage, pipeline = _env_pipeline(conn)
        did = run_once(PgStore(conn), storage, pipeline)
    print("processed one run" if did else "queue empty")
    return 0


def _heartbeat_thread(worker_id: str, stop: threading.Event, interval: float = 10.0) -> threading.Thread:
    """Own connection, so a long model call does not make the worker look unavailable."""
    import psycopg

    from ingestion.pg_store import PgStore

    def beat() -> None:
        with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as c:
            store = PgStore(c, worker_id)
            while not stop.is_set():
                try:
                    store.heartbeat()
                except Exception as e:  # noqa: BLE001 - keep beating; the poll loop reports real failures
                    print(f"heartbeat failed: {e}", file=sys.stderr)
                stop.wait(interval)

    t = threading.Thread(target=beat, daemon=True)
    t.start()
    return t


def cmd_loop(_a) -> int:
    import psycopg

    from ingestion.pg_store import PgStore
    from ingestion.runner import run_once

    worker_id = f"{socket.gethostname()}:{os.getpid()}"
    stop = threading.Event()
    print(f"worker {worker_id} polling (Ctrl+C to stop)")
    try:
        with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as conn:
            _heartbeat_thread(worker_id, stop)
            store = PgStore(conn, worker_id)
            storage, pipeline = _env_pipeline(conn)
            while True:
                store.heartbeat()
                if not run_once(store, storage, pipeline):
                    time.sleep(2)
    except KeyboardInterrupt:
        print("stopped")
    finally:
        stop.set()
    return 0


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="ingestion.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("extract")
    e.add_argument("file"); e.add_argument("--source-id", required=True); e.add_argument("--publisher", required=True)
    e.add_argument("--title", required=True); e.add_argument("--out", default="out")
    e.set_defaults(fn=cmd_extract)
    b = sub.add_parser("blocks")
    b.add_argument("file")
    b.set_defaults(fn=cmd_blocks)
    pl = sub.add_parser("plan")
    pl.add_argument("file"); pl.add_argument("--topic", help="comma-separated keywords (default: air travel)")
    pl.add_argument("--model", default=os.environ.get("LLM_MODEL")); pl.add_argument("--budget", type=int)
    pl.add_argument("--cross-check", action="store_true")
    pl.set_defaults(fn=cmd_plan)
    x = sub.add_parser("excerpt")
    x.add_argument("file"); x.add_argument("--sheet", required=True); x.add_argument("--rows", required=True)
    x.add_argument("--out", required=True)
    x.set_defaults(fn=cmd_excerpt)
    sub.add_parser("once").set_defaults(fn=cmd_once)
    sub.add_parser("loop").set_defaults(fn=cmd_loop)
    a = p.parse_args(argv)
    try:
        return a.fn(a)
    except LlmError as ex:
        print(f"LLM error: {ex}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
