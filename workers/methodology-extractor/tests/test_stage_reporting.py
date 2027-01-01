"""Stage reporting, cancellation and LLM call records, with an in-memory store (no database)."""
import json
from pathlib import Path

import pytest

from extraction.llm_client import LlmError
from ingestion.pipeline import make_pipeline
from ingestion.runner import QueuedRun, run_once
from ingestion.source import SourceFile
from tests.test_llm_flow import CANDS, Fake, make_xlsx


class FakeStore:
    """Implements RunStore + Reporter; records everything the contract says the worker writes."""

    def __init__(self, runs, cancel_after=None):
        self.runs, self.stages, self.logs, self.done = list(runs), {}, [], {}
        self.cancel_before = cancel_after  # cancel becomes requested once this stage has ended
        self.order = []

    def claim_next(self):
        if not self.runs:
            return None
        r = self.runs.pop(0)
        self.stages[(r.id, "upload")] = ("succeeded", {"checksum": "c", "media_type": "xlsx"})
        self.order.append("upload")
        return r

    def stage_start(self, run_id, stage):
        self.stages[(run_id, stage)] = ("running", {})
        self.order.append(stage)

    def stage_end(self, run_id, stage, status, details):
        self.stages[(run_id, stage)] = (status, details)

    def log(self, run_id, stage, level, message):
        self.logs.append((run_id, stage, level, message))

    def cancel_requested(self, run_id):
        return self.cancel_before is not None and self.cancel_before in self.order_done()

    def order_done(self):
        return [s for (_r, s), (st, _d) in self.stages.items() if st in ("succeeded", "failed")]

    def finish(self, run_id, status, out, rep, flags, error, model=None):
        self.done[run_id] = (status, out, rep, error)


class Puts(dict):
    def put(self, key, data):
        self[key] = data


class Conn:
    def __init__(self, sha):
        self.sha = sha

    def execute(self, _sql, _params):
        class R:
            def fetchone(_s):
                return ("P", "T", "k", self.sha, "xlsx", None, "approved")
        return R()


@pytest.fixture
def xlsx(tmp_path):
    f = tmp_path / "s.xlsx"
    make_xlsx(f)
    sha = SourceFile.from_path(f, source_id="s", publisher="P", title="T").checksum_sha256
    return f, sha


def pipeline_for(xlsx, client, put):
    f, sha = xlsx
    return make_pipeline(Conn(sha), lambda _k: f.read_bytes(), client, put=put.put)


STAGE_ORDER = ["upload", "parse", "extract", "validate", "draft"]


def test_successful_run_writes_all_stages_in_order_with_details(xlsx):
    store, puts = FakeStore([QueuedRun("r1", "s", {"prompt_version": "v1"})]), Puts()
    assert run_once(store, puts, pipeline_for(xlsx, Fake(), puts))
    assert store.order == STAGE_ORDER
    assert {s: store.stages[("r1", s)][0] for s in STAGE_ORDER} == {s: "succeeded" for s in STAGE_ORDER}
    parse = store.stages[("r1", "parse")][1]
    assert {k: parse[k] for k in ("blocks", "ocr_pages", "unread_pages")} == {"blocks": 1, "ocr_pages": 0, "unread_pages": []}
    assert parse["prefilter"]["kept"] == 1 and parse["chunks"] == 1 and parse["estimated_tokens"] > 0
    ex = store.stages[("r1", "extract")][1]
    assert (ex["model_provider"], ex["model_name"], ex["prompt_version"]) == ("fake", "fake-1", "v1")
    assert store.stages[("r1", "validate")][1] == {"flags": []}
    d = store.stages[("r1", "draft")][1]
    assert d == {"output_key": "extractions/r1/draft.json", "report_key": "extractions/r1/report.md", "candidates": 1}
    assert d["output_key"] in puts
    assert store.done["r1"][0] == "review"


def test_extract_details_list_one_record_per_llm_call_and_bodies_hold_no_credentials(xlsx):
    class Keyed(Fake):
        _key = "SECRET-API-KEY-123"

    store, puts = FakeStore([QueuedRun("r1", "s")]), Puts()
    pipeline = pipeline_for(xlsx, Keyed(), puts)
    run_once(store, puts, pipeline)
    calls = store.stages[("r1", "extract")][1]["calls"]
    assert [c["n"] for c in calls] == [1]
    assert calls[0]["request_key"] == "extractions/r1/llm/001-request.json"
    assert calls[0]["response_key"] == "extractions/r1/llm/001-response.json" and calls[0]["ms"] >= 0
    req, res = json.loads(puts[calls[0]["request_key"]]), json.loads(puts[calls[0]["response_key"]])
    assert {"system", "user", "schema"} <= set(req) and res["response"] == CANDS
    everything = b"".join(v for k, v in puts.items() if "/llm/" in k).decode().lower()
    assert "secret-api-key" not in everything and "authorization" not in everything and "x-api-key" not in everything


def test_cross_check_calls_are_numbered_in_the_same_log(xlsx):
    f, sha = xlsx
    store, puts = FakeStore([QueuedRun("r1", "s")]), Puts()
    p = make_pipeline(Conn(sha), lambda _k: f.read_bytes(), Fake(), Fake(), put=puts.put)
    run_once(store, puts, p)
    assert [c["n"] for c in store.stages[("r1", "extract")][1]["calls"]] == [1, 2]


def test_failure_in_extract_marks_extract_failed_and_skips_the_rest(xlsx):
    class Boom(Fake):
        def complete_json(self, *a):
            raise LlmError("LLM HTTP 500: down")

    store, puts = FakeStore([QueuedRun("r1", "s")]), Puts()
    run_once(store, puts, pipeline_for(xlsx, Boom(), puts))
    st = {s: store.stages[("r1", s)] for s in STAGE_ORDER}
    assert st["parse"][0] == "succeeded" and st["extract"][0] == "failed"
    assert "LLM HTTP 500" in st["extract"][1]["error"] and len(st["extract"][1]["error"]) <= 500
    assert st["validate"][0] == "skipped" and st["draft"][0] == "skipped"
    assert store.done["r1"][0] == "failed" and "LLM HTTP 500" in store.done["r1"][3]
    assert any(l[1] == "extract" and l[2] == "error" for l in store.logs)
    # the failed call is still recorded so the admin can open its request
    assert store.stages[("r1", "extract")][1].get("error")


def test_error_before_any_stage_fails_the_first_pending_stage(xlsx):
    f, sha = xlsx

    def bad_fetch(_k):
        raise OSError("storage down")

    store, puts = FakeStore([QueuedRun("r1", "s")]), Puts()
    run_once(store, puts, make_pipeline(Conn(sha), bad_fetch, Fake(), put=puts.put))
    assert store.stages[("r1", "parse")][0] == "failed" and "storage down" in store.stages[("r1", "parse")][1]["error"]
    assert [store.stages[("r1", s)][0] for s in ("extract", "validate", "draft")] == ["skipped"] * 3


def test_log_lines_are_recorded_with_their_stage(xlsx):
    store, puts = FakeStore([QueuedRun("r1", "s")]), Puts()
    run_once(store, puts, pipeline_for(xlsx, Fake(), puts))
    by_stage = {s for (_r, s, _l, _m) in store.logs}
    assert {"parse", "extract", "validate", "draft"} <= by_stage
    assert any("parsed 1 blocks" in m for (_r, s, _l, m) in store.logs if s == "parse")


def test_unknown_prompt_version_fails_the_extract_stage(xlsx):
    store, puts = FakeStore([QueuedRun("r1", "s", {"prompt_version": "v99"})]), Puts()
    run_once(store, puts, pipeline_for(xlsx, Fake(), puts))
    assert store.stages[("r1", "extract")][0] == "failed" and "v99" in store.stages[("r1", "extract")][1]["error"]


def test_model_from_settings_is_used_via_a_client_factory(xlsx):
    seen = []

    def factory(settings):
        seen.append(settings.get("model"))
        c = Fake()
        c.model = settings.get("model") or "fake-1"
        return c

    store, puts = FakeStore([QueuedRun("r1", "s", {"model": "stub-model-b"})]), Puts()
    run_once(store, puts, pipeline_for(xlsx, factory, puts))
    assert seen == ["stub-model-b"] and store.stages[("r1", "extract")][1]["model_name"] == "stub-model-b"


# --- cancellation (US4) ---

def test_cancel_requested_before_a_stage_skips_the_rest_and_ends_cancelled(xlsx):
    store, puts = FakeStore([QueuedRun("r1", "s")], cancel_after="parse"), Puts()
    run_once(store, puts, pipeline_for(xlsx, Fake(), puts))
    st = {s: store.stages[("r1", s)][0] for s in STAGE_ORDER}
    assert st == {"upload": "succeeded", "parse": "succeeded", "extract": "skipped", "validate": "skipped", "draft": "skipped"}
    assert store.done["r1"][0] == "cancelled" and store.done["r1"][3] is None
    assert any("cancelled by request" in m for (_r, _s, _l, m) in store.logs)
    assert not puts  # nothing was extracted or stored


def test_cancel_before_the_first_stage_skips_everything(xlsx):
    store, puts = FakeStore([QueuedRun("r1", "s")], cancel_after="upload"), Puts()
    run_once(store, puts, pipeline_for(xlsx, Fake(), puts))
    assert [store.stages[("r1", s)][0] for s in ("parse", "extract", "validate", "draft")] == ["skipped"] * 4
    assert store.done["r1"][0] == "cancelled"
