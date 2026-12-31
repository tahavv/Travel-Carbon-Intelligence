import json
from pathlib import Path

import jsonschema
import pytest

from drafts.draft_package import build_package, review_report
from evidence.normalize import Block
from extraction.extract import extract
from extraction.schema import Candidate, Evidence
from ingestion.runner import QueuedRun, run_once
from ingestion.source import SourceFile
from validation import has_blockers, validate
from validation.conflicts import check_conflicts
from validation.cross_check import cross_check
from validation.ranges import check_ranges
from validation.units import check_units
from validation.unknowns import check_unknowns

ROOT = Path(__file__).parents[3]
BLOCKS = [
    Block("table_row", "Economy class | passenger.km | Without RF 0.07435", {"sheet": "Air", "row": 25}),
    Block("table_row", "Business class | passenger.km | Without RF 0,11152", {"sheet": "Air", "row": 26}),
]
SRC = SourceFile(source_id="s", publisher="P", title="T", path=Path("."), media_type="xlsx", checksum_sha256="a" * 64)


class Fake:
    provider, model = "fake", "fake-1"

    def __init__(self, candidates):
        self.candidates = candidates

    def complete_json(self, system, user, schema):
        assert "NEVER invent" in system and "[0] Economy" in user
        return {"candidates": self.candidates}


def cand(**kw):
    base = dict(kind="factor", value=0.07435, unit="kgCO2e/passenger.km", inferred=False, evidence_block_ids=[0])
    return {**base, **kw}


def codes(d):
    return {(f.candidate_id, f.code, f.severity) for f in d.validation_flags}


def test_grounded_candidate_takes_evidence_from_our_blocks():
    d = validate(extract(BLOCKS, SRC, Fake([cand()])))
    e = d.candidates[0].evidence[0]
    assert (e.sheet, e.row, e.source_id) == ("Air", 25, "s") and "0.07435" in e.excerpt
    assert not has_blockers(d)


def test_comma_decimal_is_found_in_the_cited_block():
    d = extract(BLOCKS, SRC, Fake([cand(value=0.11152, evidence_block_ids=[1])]))
    assert not d.validation_flags


def test_invented_value_and_bad_block_ids_are_blockers():
    d = extract(BLOCKS, SRC, Fake([cand(value=0.5), cand(evidence_block_ids=[9]), cand(evidence_block_ids=[])]))
    assert [c.code for c in d.validation_flags] == ["MISSING_EVIDENCE"] * 3
    assert all(f.severity == "blocker" for f in d.validation_flags) and has_blockers(d)


def test_placeholder_and_missing_unit_and_unknown_value():
    d = validate(extract(BLOCKS, SRC, Fake([
        cand(value="unknown"), cand(unit=None), cand(value=None), cand(unit="km/h"),
    ])))
    got = codes(d)
    assert ("c1", "SCHEMA_ERROR", "blocker") in got
    assert ("c2", "MISSING_UNIT", "blocker") in got
    assert ("c3", "SCHEMA_ERROR", "blocker") in got
    assert ("c4", "MISSING_UNIT", "blocker") in got
    ok = Candidate(candidate_id="x", kind="factor", value=None, unknown_fields=["value"], inferred=False,
                   evidence=[Evidence(source_id="s", sheet="a", excerpt="e")])
    assert check_unknowns(ok) == []


def test_range_flag_warns_and_never_changes_the_value():
    c = Candidate(candidate_id="x", kind="factor", value=50.0, unit="kgCO2e/passenger.km", inferred=False,
                  evidence=[Evidence(source_id="s", sheet="a", excerpt="e")])
    f = check_ranges(c)
    assert [(x.code, x.severity) for x in f] == [("OUT_OF_RANGE", "warning")] and c.value == 50.0
    assert check_units(c) == []


def test_conflicts_and_duplicates():
    mk = lambda i, v: Candidate(candidate_id=i, kind="factor", value=v, unit="kg/km", conditions={"h": 1}, inferred=False,
                                evidence=[Evidence(source_id="s", sheet="a", excerpt="e")])
    f = check_conflicts([mk("a", 1.0), mk("b", 1.0), mk("c", 2.0)])
    assert [(x.candidate_id, x.severity) for x in f] == [("b", "warning"), ("c", "blocker")]


def test_inferred_is_flagged_for_the_reviewer():
    d = validate(extract(BLOCKS, SRC, Fake([cand(inferred=True)])))
    assert ("c1", "INFERRED_INTERPRETATION", "warning") in codes(d)


def test_cross_check_disagreement_is_a_flag_not_an_edit():
    d = extract(BLOCKS, SRC, Fake([cand()]))
    d = cross_check(d, BLOCKS, Fake([cand(value=0.99)]))
    assert d.candidates[0].value == 0.07435 and d.candidates[0].cross_check.agrees is False
    assert ("c1", "CROSS_CHECK_DISAGREEMENT", "warning") in codes(d)
    d2 = cross_check(extract(BLOCKS, SRC, Fake([cand()])), BLOCKS, Fake([cand()]))
    assert d2.candidates[0].cross_check.agrees is True and d2.run.cross_check_model == "fake-1"


def test_draft_package_is_always_a_draft_and_matches_the_registry_schema():
    d = validate(extract(BLOCKS, SRC, Fake([cand(meaning="economy short-haul")])))
    pkg = build_package(d, SRC, "demo", "1")
    jsonschema.validate(pkg, json.loads((ROOT / "registry/schema/registry-release.schema.json").read_text()))
    assert pkg["status"] == "draft" and pkg["boundaries"]["gas_basis"] == "unknown"
    assert "cannot be calculated or published" in review_report(d)


class MemStore:
    def __init__(self, runs):
        self.runs, self.done = list(runs), {}

    def claim_next(self):
        return self.runs.pop(0) if self.runs else None

    def finish(self, run_id, status, out, rep, flags, error):
        self.done[run_id] = (status, out, rep, error)


class MemStorage(dict):
    def put(self, key, data):
        self[key] = data


def test_runner_ends_in_review_or_failed_never_approved():
    d = validate(extract(BLOCKS, SRC, Fake([cand()])))
    store, st = MemStore([QueuedRun("r1", "s"), QueuedRun("r2", "s")]), MemStorage()

    def pipeline(run):
        if run.id == "r2":
            raise RuntimeError("boom")
        return d, build_package(d, SRC, "demo", "1")

    assert run_once(store, st, pipeline) and run_once(store, st, pipeline) and not run_once(store, st, pipeline)
    assert store.done["r1"][0] == "review" and "extractions/r1/draft.json" in st
    assert store.done["r2"][0] == "failed" and "boom" in store.done["r2"][3]
    assert "approved" not in {v[0] for v in store.done.values()}


def test_eval_scores_a_perfect_and_an_inventing_model():
    from tests.eval.run_eval import evaluate  # noqa: PLC0415

    gold = Path(__file__).parent / "gold" / "defra-air.json"
    unit = "kgCO2e/passenger.km"
    perfect = Fake([cand(value=0.07559, unit=unit, evidence_block_ids=[0], conditions={'c': 'avg'}), cand(value=0.07435, unit=unit, evidence_block_ids=[1], conditions={'c': 'eco'}),
                    cand(value=0.11152, unit=unit, evidence_block_ids=[2], conditions={'c': 'bus'})])
    r = evaluate(_GoldClient(perfect), gold, SRC)
    assert r == {"numeric_recall": 1.0, "unit_accuracy": 1.0, "citation_accuracy": 1.0, "invented_values": 0, "blockers": 0}
    bad = evaluate(_GoldClient(Fake([cand(value=0.5, unit=unit, evidence_block_ids=[0])])), gold, SRC)
    assert bad["numeric_recall"] == 0 and bad["invented_values"] == 1 and bad["blockers"] >= 1


class _GoldClient:
    provider, model = "fake", "fake-1"

    def __init__(self, inner):
        self.inner = inner

    def complete_json(self, system, user, schema):
        return {"candidates": self.inner.candidates}


def test_pg_store_claims_once_and_never_approves():
    import os
    psycopg = pytest.importorskip("psycopg")
    url = os.environ.get("DATABASE_URL")
    if not url:
        pytest.skip("DATABASE_URL not set")
    try:
        conn = psycopg.connect(url, autocommit=True)
    except Exception:
        pytest.skip("database not reachable")
    from ingestion.pg_store import PgStore

    sid = conn.execute(
        "INSERT INTO source_documents (publisher,title,object_key,checksum_sha256,media_type,license_review_status) "
        "VALUES ('p','pgstore-test','k',md5(random()::text)||md5(random()::text),'csv','pending') RETURNING id"
    ).fetchone()[0]
    rid = conn.execute("INSERT INTO extraction_runs (source_document_id) VALUES (%s) RETURNING id", (sid,)).fetchone()[0]
    try:
        store = PgStore(conn)
        run = store.claim_next()
        assert run and run.id == str(rid)
        assert store.claim_next() is None  # already running
        with pytest.raises(ValueError):
            store.finish(run.id, "approved", None, None, [], None)
        store.finish(run.id, "review", "o", "r", [{"code": "X"}], None)
        assert conn.execute("SELECT status FROM extraction_runs WHERE id=%s", (rid,)).fetchone()[0] == "review"
    finally:
        conn.execute("DELETE FROM extraction_runs WHERE id=%s", (rid,))
        conn.execute("DELETE FROM source_documents WHERE id=%s", (sid,))
        conn.close()
