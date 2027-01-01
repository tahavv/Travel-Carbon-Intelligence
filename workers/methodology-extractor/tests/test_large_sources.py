"""Spec 005: relevance pre-filter, chunking, per-chunk extraction with resume, merge, CSV, plan CLI."""
import json
import re
from pathlib import Path

import openpyxl
import pytest

from evidence.normalize import Block, normalize_spreadsheet_rows
from extraction.extract import render_blocks
from extraction.llm_client import LlmError
from extraction.schema import DraftSource, Run
from ingestion.chunker import budget_for, estimate_tokens, line, plan_chunks
from ingestion.cli import main
from ingestion.merge import chunk_result, merge_results
from ingestion.pipeline import parse, run_on_file
from ingestion.plan import CostGuardError, build_plan
from ingestion.relevance import Topic, select_blocks
from ingestion.runner import QueuedRun, StageReporter
from ingestion.source import SourceFile
from validation import validate


def row(text, sheet="S", r=1, ctx=()):
    return Block("table_row", text, {"sheet": sheet, "row": r}, ctx=ctx)


# ---- pre-filter -----------------------------------------------------------------------------------------------

def test_prefilter_keeps_air_rows_fr_and_en_and_drops_the_rest_with_reasons():
    blocks = [
        row("A: Flights | B: Long-haul | C: Economy class | D: passenger.km | E: 0.11704", "Air"),
        row("A: Transport aérien | S: kgCO2e/passager.km | E: 0.187", "FR"),
        row("A: Train | S: kgCO2e/passager.km | E: 0.0032", "FR"),          # the unit alone is not air
        row("A: Air comprimé | S: kgCO2e/m3 | E: 0.01", "FR"),               # "air" alone is not air travel
        row("A: Repair of chairs | S: kg | E: 2", "FR"),                      # no substring match on "air"
        row("A: Diesel | D: litres | E: 2.5", "Fuels"),
        row("A: Avion cargo | S: kgCO2e/t.km | E: 1.2", "FR"),               # air freight is another topic
    ]
    sel = select_blocks(blocks)
    assert sel.kept == [0, 1]
    assert sel.stats["kept"] == 2 and sel.stats["dropped"] == 5 and sel.stats["total"] == 7
    assert sel.stats["by_sheet"]["FR"] == {"kept": 1, "dropped": 4} and sel.stats["by_sheet"]["Fuels"]["dropped"] == 1
    assert sel.stats["by_rule"]["dropped:no-topic-match"] == 4 and sel.stats["by_rule"]["dropped:excluded:cargo"] == 1 and "kept:keyword:flights" in sel.stats["by_rule"]


def test_prefilter_unit_with_cabin_term_and_topic_sheet_numbers():
    blocks = [row("C: Business class | D: passenger.km | E: 0.3", "Other"),
              row("A: Domestic | E: 0.22928", "Business travel- air"),
              row("A: Guidance text without numbers", "Business travel- air")]
    assert select_blocks(blocks).kept == [0, 1]


def test_custom_topic_keywords_replace_the_defaults():
    blocks = [row("A: Flights | E: 1"), row("A: Rail freight | E: 2"), row("A: Ferry | E: 3")]
    assert select_blocks(blocks, Topic.from_settings({"topic_keywords": ["ferry", "rail"]})).kept == [1, 2]
    assert select_blocks(blocks, Topic.from_settings({"topic_keywords": []})).kept == [0]


# ---- chunker ---------------------------------------------------------------------------------------------------

def table(n, sheet="S", width=80):
    """header block 0 + n data rows (global ids 1..n), each with the header as context."""
    hdr = row("A: Activity | B: Unit | C: Factor", sheet, 1)
    return [hdr] + [row(f"A: Flights {k} | B: passenger.km | C: 0.{k:04d} " + "x" * width, sheet, k + 1, ctx=(0,)) for k in range(1, n + 1)]


def test_every_chunk_carries_the_header_of_each_row_and_respects_the_budget():
    blocks = table(60)
    chunks = plan_chunks(blocks, list(range(1, 61)), budget=600, overhead=50, overlap=1)
    assert len(chunks) > 3
    covered = set()
    for c in chunks:
        assert 0 in c.indices, "table header missing from a chunk"
        assert c.tokens <= 600
        assert c.tokens == 50 + sum(estimate_tokens(line(i, blocks[i])) for i in c.indices)
        covered |= set(c.indices)
    assert covered == set(range(61))


def test_overlap_repeats_only_the_rows_where_a_table_continues():
    blocks = table(30)
    chunks = plan_chunks(blocks, list(range(1, 31)), budget=500, overhead=0, overlap=1)
    for a, b in zip(chunks, chunks[1:]):
        assert len((set(a.indices) & set(b.indices)) - {0}) == 1 and max(a.indices) in b.indices
    assert plan_chunks(blocks, list(range(1, 31)), budget=500, overhead=0, overlap=0)[1].indices[1] == max(chunks[0].indices) + 1


def test_small_tables_share_a_chunk_and_a_table_is_not_split_when_it_fits():
    a, b = table(5, "A"), table(5, "B")
    blocks = a + [Block(x.kind, x.text, x.ref, ctx=tuple(i + 6 for i in x.ctx)) for x in b]
    kept = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11]
    assert len(plan_chunks(blocks, kept, budget=5000)) == 1
    tight = plan_chunks(blocks, kept, budget=estimate_tokens(render_blocks(blocks)) // 2 + 60)
    assert len(tight) == 2 and {blocks[i].ref["sheet"] for i in tight[0].indices} == {"A"}  # split on the table boundary


def test_budget_table_and_setting():
    assert budget_for("claude-sonnet-5-5") == 12_000 and budget_for("llama3") == 6_000 and budget_for(None) == 12_000
    assert budget_for("claude-x", {"chunk_token_budget": 3000}) == 3000


# ---- plan and cost guard ---------------------------------------------------------------------------------------

def test_cost_guard_fails_with_the_estimate_and_empty_topic_is_refused():
    blocks = table(200, width=200)
    plan = build_plan(blocks, {"chunk_token_budget": 1500, "max_chunks": 3}, "m")
    assert len(plan.chunks) > 3
    with pytest.raises(CostGuardError, match=r"\d+ chunks, ~[\d,]+ estimated input tokens .* 3 chunks"):
        plan.guard()
    with pytest.raises(CostGuardError, match="max_estimated_tokens"):
        build_plan(blocks, {"max_estimated_tokens": 1000}, "m").guard()
    with pytest.raises(CostGuardError, match="No block"):
        build_plan([row("A: Diesel | E: 1")], {}, "m").guard()
    assert build_plan(blocks, {"max_chunks": 1000, "max_estimated_tokens": 10**9}, "m", cross_check=True).calls_per_chunk == 2


# ---- per-chunk run, resume, merge -------------------------------------------------------------------------------

def big_xlsx(path: Path, n=120) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Air"
    ws.append(["Activity", "Class", "Unit", "Factor"])
    for k in range(1, n + 1):
        ws.append([f"Flights {k}", "Economy class", "passenger.km", round(0.1 + k / 1000, 4)])
    wb.save(path)


class PerRow:
    """Fake model: one candidate per shown row, citing that row. Counts calls; can fail on a given call."""
    provider, model = "fake", "fake-1"

    def __init__(self, fail_on=None):
        self.calls, self.fail_on, self.usage = 0, fail_on, None

    def complete_json(self, system, user, schema):
        self.calls += 1
        if self.calls == self.fail_on:
            raise LlmError("boom")
        self.usage = {"input_tokens": 100, "output_tokens": 10}
        out = []
        for i, text in re.findall(r"^\[(\d+)\] (.*)$", user, re.M):
            v = re.search(r"D: (0\.\d+)", text)
            if v:
                out.append({"kind": "factor", "value": float(v.group(1)), "unit": "kg CO2e per passenger.km", "inferred": False,
                            "conditions": {"row": int(i)}, "evidence_block_ids": [int(i)]})
        return {"candidates": out}


@pytest.fixture
def air(tmp_path):
    f = tmp_path / "air.xlsx"
    big_xlsx(f)
    return f, SourceFile.from_path(f, source_id="s", publisher="P", title="T")


class Cache(dict):
    def put(self, key, run_id, idx, result):
        self[key] = result


SETTINGS = {"chunk_token_budget": 1800, "max_chunks": 100}


def test_run_extracts_per_chunk_and_merges_everything_with_values_grounded(air):
    f, src = air
    client = PerRow()
    draft, _ = run_on_file(f, src, client, settings=SETTINGS, cache=Cache())
    n_chunks = build_plan(parse(f), SETTINGS, "fake-1").chunks
    assert client.calls == len(n_chunks) > 2
    factors = [c for c in draft.candidates if c.kind == "factor"]
    assert len(factors) == 120 and len({c.candidate_id for c in draft.candidates}) == len(draft.candidates)
    assert not [x for x in draft.validation_flags if x.severity == "blocker"]  # overlap rows collapsed, not conflicting


def test_retry_after_a_failed_chunk_does_not_call_the_model_again_for_finished_chunks(air):
    f, src = air
    cache = Cache()
    first = PerRow(fail_on=3)
    with pytest.raises(LlmError):
        run_on_file(f, src, first, settings=SETTINGS, cache=cache)
    assert first.calls == 3 and len(cache) == 2           # chunks 1-2 persisted
    second = PerRow()
    draft, _ = run_on_file(f, src, second, settings=SETTINGS, cache=cache)
    total = len(build_plan(parse(f), SETTINGS, "fake-1").chunks)
    assert second.calls == total - 2 and len(draft.candidates) == 120
    third = PerRow()
    run_on_file(f, src, third, settings=SETTINGS, cache=cache)
    assert third.calls == 0


def test_chunk_progress_is_reported_and_usage_is_summed(air):
    f, src = air

    class Store:
        def __init__(self):
            self.progress, self.logs, self.end = [], [], {}

        def stage_progress(self, run_id, stage, details):
            self.progress.append(details)

        def stage_end(self, run_id, stage, status, details):
            self.end[stage] = details

        def log(self, run_id, stage, level, message):
            self.logs.append(message)

    st = Store()
    run_on_file(f, src, PerRow(), run_id="r", rep=StageReporter(st, "r"), settings=SETTINGS, cache=Cache())
    total = st.end["extract"]["chunks"]["total"]
    assert [p["chunks"]["done"] for p in st.progress] == list(range(1, total + 1))
    assert any(m.startswith(f"chunk 1/{total}") for m in st.logs) and any(m.startswith("pre-filter") for m in st.logs)
    assert st.end["extract"]["actual_tokens"] == {"input_tokens": 100 * total, "output_tokens": 10 * total}
    assert st.end["parse"]["prefilter"]["kept"] == 120 and st.end["parse"]["estimated_tokens"] > 0


def test_cost_guard_stops_the_parse_stage_before_any_model_call(air):
    f, src = air
    client = PerRow()
    with pytest.raises(CostGuardError):
        run_on_file(f, src, client, settings={**SETTINGS, "max_chunks": 1}, cache=Cache())
    assert client.calls == 0


def cand(cid, value, row_no, unit="kg", cond=None):
    return {"candidate_id": cid, "kind": "factor", "value": value, "unit": unit, "inferred": False, "conditions": cond,
            "evidence": [{"source_id": "s", "sheet": "S", "row": row_no, "excerpt": "x"}]}


def test_merge_collapses_identical_keeps_conflicts_visible_and_remaps_flags():
    r1 = {"candidates": [cand("c1", 0.5, 2), cand("c2", 0.7, 3, cond={"a": 1})], "raw": 3,
          "flags": [{"candidate_id": "c3", "code": "MISSING_EVIDENCE", "severity": "blocker", "message": "bad ids"}], "usage": None}
    r2 = {"candidates": [cand("c1", 0.5, 2), cand("c2", 0.9, 4, cond={"a": 1})], "raw": 2,
          "flags": [{"candidate_id": "c1", "code": "CROSS_CHECK_DISAGREEMENT", "severity": "warning", "message": "alt"}], "usage": None}
    d = merge_results([r1, r2], Run(run_id="r", parser_version="p"), DraftSource(source_id="s", document_checksum="sha256:" + "0" * 64))
    assert [(c.candidate_id, c.value) for c in d.candidates] == [("c1", 0.5), ("c2", 0.7), ("c5", 0.9)]
    assert {(f.candidate_id, f.code) for f in d.validation_flags} == {("c3", "MISSING_EVIDENCE"), ("c1", "CROSS_CHECK_DISAGREEMENT")}
    flags = validate(d).validation_flags
    assert any(f.code == "DUPLICATE_OR_CONFLICT" and f.severity == "blocker" and f.candidate_id == "c5" for f in flags)  # 0.7 vs 0.9


def test_chunk_result_round_trips_through_json(air):
    f, src = air
    cache = Cache()
    run_on_file(f, src, PerRow(), settings=SETTINGS, cache=cache)
    res = next(iter(cache.values()))
    assert json.loads(json.dumps(res)) == res and res["raw"] >= len(res["candidates"]) > 0


# ---- CSV and plan CLI ------------------------------------------------------------------------------------------

def test_csv_latin1_semicolon_header_context_and_record_numbers(tmp_path):
    p = tmp_path / "base.csv"
    p.write_bytes(('Identifiant;Nom base français;Unité français;Total\r\n'
                   '1;"Transport aérien;\nvol moyen";kgCO2e/passager.km;0,187\r\n'
                   '2;Train;kgCO2e/passager.km;0,003\r\n').encode("cp1252"))
    blocks = normalize_spreadsheet_rows(p)
    assert [b.ref["row"] for b in blocks] == [1, 2, 3] and blocks[0].ctx == () and blocks[1].ctx == (0,) == blocks[2].ctx
    assert "Unité" in blocks[0].text and "aérien;" in blocks[1].text and "\n" not in blocks[1].text and blocks[1].ref["sheet"] == "base.csv"
    assert select_blocks(blocks).kept == [1]


def test_csv_comma_and_utf8(tmp_path):
    p = tmp_path / "a.csv"
    p.write_text("name,unit,v\nFlights,pkm,0.1\n", encoding="utf-8-sig")
    assert [b.text for b in normalize_spreadsheet_rows(p)][1] == "A: Flights | B: pkm | C: 0.1"


def test_plan_cli_prints_counts_without_any_llm_config(air, capsys, monkeypatch):
    for k in ("LLM_PROVIDER", "LLM_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    assert main(["plan", str(air[0]), "--budget", "1800"]) == 0
    out = capsys.readouterr().out
    assert "kept 120 of 121 blocks" in out and "Air: kept 120, dropped 1" in out and "chunk(s)" in out and "cost guard: ok" in out
    assert main(["blocks", str(air[0])]) == 0


# ---- usage, cancel, traces -----------------------------------------------------------------------------------------

def test_providers_expose_reported_usage():
    from extraction.llm_client import AnthropicClient, GeminiClient, OpenAICompatibleClient
    cands = {"candidates": []}
    cases = [
        (AnthropicClient, {"content": [{"type": "tool_use", "input": cands}], "usage": {"input_tokens": 7, "output_tokens": 2}}),
        (OpenAICompatibleClient, {"choices": [{"message": {"content": json.dumps(cands)}}], "usage": {"prompt_tokens": 7, "completion_tokens": 2}}),
        (GeminiClient, {"candidates": [{"content": {"parts": [{"text": json.dumps(cands)}]}}],
                        "usageMetadata": {"promptTokenCount": 7, "candidatesTokenCount": 2}}),
    ]
    for cls, reply in cases:
        c = cls("m", "k", post=lambda *_a, r=reply: r)
        c.complete_json("s", "u", {})
        assert c.usage == {"input_tokens": 7, "output_tokens": 2}


def test_cancel_is_honoured_between_chunks_and_every_call_is_traced(air):
    from extraction.llm_client import CallLog, ObjectTracingClient
    from ingestion.runner import Cancelled
    f, src = air
    puts, calls = {}, CallLog()
    client = ObjectTracingClient(PerRow(), lambda k, d: puts.__setitem__(k, d), "r1", calls)

    class Store:
        n = 0

        def cancel_requested(self, _id):
            return False

    st = Store()
    rep = StageReporter(st, "r1")
    run_on_file(f, src, client, run_id="r1", rep=rep, settings=SETTINGS, cache=Cache(), calls=calls)
    assert len(calls.calls) > 2 and all(f"extractions/r1/llm/{c['n']:03d}-request.json" in puts for c in calls.calls)
    base = client._inner.calls
    st.cancel_requested = lambda _id: client._inner.calls >= base + 2  # an admin cancels after chunk 2 of the next run
    with pytest.raises(Cancelled):
        run_on_file(f, src, client, run_id="r1", rep=StageReporter(st, "r1"), settings=SETTINGS, cache=None, calls=calls)
    assert client._inner.calls == base + 2
