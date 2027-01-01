"""Full worker flow for one run: source row -> original from object storage -> parse -> extract -> validate
-> (optional cross-check) -> registry draft package. Never publishes. Each stage is reported through a
StageReporter (see ingestion/runner.py) so the admin console can show it."""
from __future__ import annotations

import contextlib
import hashlib
import json
import tempfile
import urllib.request
import uuid
from pathlib import Path
from typing import Callable, Protocol

from drafts.draft_package import build_package
from evidence.normalize import Block, normalize_pdf, normalize_spreadsheet_rows
from extraction.extract import PARSER_VERSION, extract, load_prompt, render_blocks
from extraction.llm_client import CallLog, LlmClient, ObjectTracingClient
from extraction.schema import DraftSource, ExtractionDraft, Run
from ingestion.merge import chunk_result, merge_results
from ingestion.plan import build_plan
from ingestion.runner import QueuedRun, StageReporter
from ingestion.source import SourceFile
from validation import validate
from validation.cross_check import cross_check

Fetch = Callable[[str], bytes]  # object_key -> bytes


class ChunkCache(Protocol):
    def get(self, key: str) -> dict | None: ...
    def put(self, key: str, run_id: str, idx: int, result: dict) -> None: ...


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


def chunk_key(source: SourceFile, prompt_version: str, client: LlmClient, second: LlmClient | None, user: str,
              refs: str = "") -> str:
    """Identity of one model call: same source, prompt, models and chunk text -> same stored result."""
    raw = "\x1f".join([source.checksum_sha256, PARSER_VERSION, prompt_version, f"{client.provider}/{client.model}",
                       f"{second.provider}/{second.model}" if second else "", user, refs])
    return hashlib.sha256(raw.encode()).hexdigest()


def _sum_usage(*parts: dict | None) -> dict | None:
    got = [p for p in parts if p and p.get("input_tokens") is not None]
    if not got or len(got) != len([p for p in parts if p is not None]):
        return None
    return {k: sum(p.get(k) or 0 for p in got) for k in ("input_tokens", "output_tokens")}


def run_on_file(path: Path, source: SourceFile, client: LlmClient, second: LlmClient | None = None,
                run_id: str | None = None, rep: StageReporter | None = None,
                settings: dict | None = None, calls: CallLog | None = None,
                cache: ChunkCache | None = None) -> tuple[ExtractionDraft, dict]:
    settings = settings or {}
    stage = (lambda n: rep.stage(n)) if rep else (lambda n: contextlib.nullcontext({}))
    log = rep.log if rep else (lambda *_a, **_k: None)
    progress = rep.progress if rep else (lambda *_a, **_k: None)

    with stage("parse") as d:
        blocks, info = parse_document(path, bool(settings.get("ocr_enabled")))
        d.update(info)
        log("parse", f"parsed {info['blocks']} blocks, {info['ocr_pages']} OCR page(s)")
        plan = build_plan(blocks, settings, client.model, second is not None)
        d.update(plan.details())
        for line in describe_plan(plan):
            log("parse", line)
        plan.guard()

    with stage("extract") as d:
        version = load_prompt(settings.get("prompt_version"))[0]
        log("extract", f"calling {client.provider}/{client.model}, prompt {settings.get('prompt_version') or 'default'}, "
                       f"{len(plan.chunks)} chunk(s)")
        results: list[dict] = []
        reused, actual = 0, []
        total = len(plan.chunks)
        for n, chunk in enumerate(plan.chunks, 1):
            if rep:
                rep.check_cancel()
            # refs: evidence coordinates come from the parse, so a parse change must not reuse a stored result.
            refs = json.dumps([blocks[i].ref for i in chunk.indices], sort_keys=True)
            key = chunk_key(source, version, client, second, render_blocks(blocks, chunk.indices), refs)
            res = cache.get(key) if cache is not None else None
            if res is not None:
                reused += 1
                log("extract", f"chunk {n}/{total}: reused stored result ({len(res['candidates'])} candidate(s))")
            else:
                log("extract", f"chunk {n}/{total}: {chunk.rows} rows, ~{chunk.tokens:,} tokens ({chunk.place})")
                part = extract(blocks, source, client, run_id, settings.get("prompt_version"), chunk.indices)
                usage = getattr(client, "usage", None)
                if second is not None:
                    log("extract", f"chunk {n}/{total}: cross-checking with {second.provider}/{second.model}")
                    part = cross_check(part, blocks, second, chunk.indices)
                    usage = _sum_usage(usage, getattr(second, "usage", None))
                res = chunk_result(part, usage)
                if cache is not None:
                    cache.put(key, run_id or "", n, res)
                actual.append(usage)
                log("extract", f"chunk {n}/{total}: {len(res['candidates'])} candidate(s)")
            results.append(res)
            progress("extract", {"chunks": {"total": total, "done": n, "reused": reused},
                                 "estimated_tokens": plan.estimated_tokens})
        draft = merge_results(results, Run(
            run_id=run_id or str(uuid.uuid4()), parser_version=PARSER_VERSION, prompt_version=version,
            model_provider=client.provider, model_name=client.model,
            cross_check_model=second.model if second else None),
            DraftSource(source_id=source.source_id, document_checksum=source.checksum))
        known = _sum_usage(*actual) if actual else None
        d.update({"model_provider": client.provider, "model_name": client.model, "prompt_version": version,
                  "calls": calls.calls if calls else [],
                  "chunks": {"total": total, "done": total, "reused": reused},
                  "estimated_tokens": plan.estimated_tokens,
                  "actual_tokens": known,  # None: the provider did not report usage (or nothing was called)
                  "raw_candidates": sum(len(r["candidates"]) for r in results)})
        log("extract", f"{len(draft.candidates)} candidate(s) after merging {total} chunk(s) "
                       f"({sum(len(r['candidates']) for r in results) - len(draft.candidates)} duplicate(s) collapsed)")

    with stage("validate") as d:
        draft = validate(draft)
        d["flags"] = [f.model_dump(exclude_none=True) for f in draft.validation_flags]
        blockers = sum(f.severity == "blocker" for f in draft.validation_flags)
        log("validate", f"{len(draft.validation_flags)} flag(s), {blockers} blocker(s)", "warning" if blockers else "info")

    return draft, build_package(draft, source, source.source_id, "draft-1")


def describe_plan(plan) -> list[str]:
    """Stage-log lines: what the pre-filter kept and dropped, and why, then the chunk plan."""
    st = plan.selection.stats
    out = [f"pre-filter '{plan.topic.name}': kept {st['kept']} of {st['total']} blocks, dropped {st['dropped']}"]
    sheets = sorted(st["by_sheet"].items(), key=lambda kv: -(kv[1]["kept"] + kv[1]["dropped"]))
    out += [f"  {name}: kept {v['kept']}, dropped {v['dropped']}" for name, v in sheets[:15]]
    if len(sheets) > 15:
        out.append(f"  ... {len(sheets) - 15} more sheet(s)/page(s)")
    rules = list(st["by_rule"].items())
    out.append("rules: " + ", ".join(f"{k}={v}" for k, v in rules[:12]) + (" ..." if len(rules) > 12 else ""))
    out.append(f"plan: {len(plan.chunks)} chunk(s) of <= {plan.budget:,} tokens, ~{plan.estimated_tokens:,} estimated "
               f"input tokens over {len(plan.chunks) * plan.calls_per_chunk} call(s)")
    return out


def make_pipeline(conn, fetch: Fetch, client, second=None, put: Callable[[str, bytes], None] | None = None,
                  cache: ChunkCache | None = None):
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
            # The stored file name, so CSV evidence reads "Base_Carbone_V23.6.csv" (a CSV's "sheet" is its file name).
            name = Path(key).name
            path = Path(d) / (name if name.lower().endswith(f".{media}") else f"source.{media}")
            path.write_bytes(fetch(key))
            src = SourceFile(source_id=sha[:12], publisher=pub, title=title, path=path, media_type=media,
                             checksum_sha256=sha, source_url=url, license_review_status=lic)
            if SourceFile.from_path(path, source_id="x", publisher="x", title="x").checksum_sha256 != sha:
                raise RuntimeError("Stored original does not match its recorded checksum")
            return run_on_file(path, src, primary, sec, run.id, rep=rep, settings=run.settings, calls=calls,
                              cache=cache)

    return pipeline
