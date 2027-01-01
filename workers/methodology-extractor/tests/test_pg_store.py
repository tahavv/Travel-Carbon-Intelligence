"""PgStore against a real Postgres (skipped without DATABASE_URL), per contracts/worker-stage-reporting.md."""
import os

import pytest

from ingestion.pg_store import PgStore
from ingestion.runner import QueuedRun, run_once
from tests.test_stage_reporting import FakeStore, Puts  # noqa: F401 - Puts reused

psycopg = pytest.importorskip("psycopg")


@pytest.fixture
def conn():
    url = os.environ.get("DATABASE_URL")
    if not url:
        pytest.skip("DATABASE_URL not set")
    try:
        c = psycopg.connect(url, autocommit=True)
    except Exception:
        pytest.skip("database not reachable")
    # isolate from other queued/running runs in a shared dev database
    c.execute("CREATE TEMP TABLE IF NOT EXISTS _t (x int)")
    sid = c.execute(
        "INSERT INTO source_documents (publisher,title,object_key,checksum_sha256,media_type,license_review_status) "
        "VALUES ('p','pgstore-003','k',md5(random()::text)||md5(random()::text),'csv','pending') RETURNING id"
    ).fetchone()[0]
    c.sid = sid
    c.execute("UPDATE extraction_runs SET status='cancelled' WHERE status IN ('queued','running') AND created_by IS DISTINCT FROM 'pgtest'")
    yield c
    c.execute("DELETE FROM extraction_runs WHERE source_document_id=%s", (sid,))
    c.execute("DELETE FROM source_documents WHERE id=%s", (sid,))
    c.execute("DELETE FROM pipeline_settings WHERE key='max_parallel_runs'")
    c.execute("DELETE FROM worker_heartbeats WHERE worker_id LIKE 'pgtest:%'")
    c.close()


def queue(conn, n=1, settings='{"model":"m","prompt_version":"v1","ocr_enabled":false}'):
    return [
        conn.execute(
            "INSERT INTO extraction_runs (source_document_id, settings, created_by, created_at) "
            "VALUES (%s,%s::jsonb,'pgtest', now() + (%s * interval '1 ms')) RETURNING id::text",
            (conn.sid, settings, i),
        ).fetchone()[0]
        for i in range(n)
    ]


def test_claim_sets_started_at_returns_settings_and_writes_the_upload_stage(conn):
    (rid,) = queue(conn)
    run = PgStore(conn).claim_next()
    assert run.id == rid and run.settings == {"model": "m", "prompt_version": "v1", "ocr_enabled": False}
    assert conn.execute("SELECT status, started_at IS NOT NULL FROM extraction_runs WHERE id=%s", (rid,)).fetchone() == ("running", True)
    st = conn.execute("SELECT status, details->>'media_type' FROM extraction_run_stages WHERE run_id=%s AND stage='upload'", (rid,)).fetchone()
    assert st == ("succeeded", "csv")


def test_claim_respects_max_parallel_runs(conn):
    a, b, c = queue(conn, 3)
    store = PgStore(conn)
    assert store.claim_next().id == a
    assert store.claim_next() is None  # default limit 1: one is running
    conn.execute("INSERT INTO pipeline_settings (key, value) VALUES ('max_parallel_runs','2'::jsonb) ON CONFLICT (key) DO UPDATE SET value='2'::jsonb")
    assert store.claim_next().id == b
    assert store.claim_next() is None  # two running now
    store.finish(a, "failed", None, None, [], "x")
    assert store.claim_next().id == c


def test_heartbeat_upserts_one_row(conn):
    s = PgStore(conn, "pgtest:1")
    s.heartbeat()
    first = conn.execute("SELECT seen_at FROM worker_heartbeats WHERE worker_id='pgtest:1'").fetchone()[0]
    s.heartbeat()
    rows = conn.execute("SELECT seen_at FROM worker_heartbeats WHERE worker_id='pgtest:1'").fetchall()
    assert len(rows) == 1 and rows[0][0] >= first


def test_stage_rows_logs_and_truncation(conn):
    (rid,) = queue(conn)
    s = PgStore(conn)
    s.claim_next()
    s.stage_start(rid, "parse")
    s.log(rid, "parse", "info", "x" * 5000)
    s.stage_end(rid, "parse", "succeeded", {"blocks": 3})
    s.stage_end(rid, "draft", "skipped", {})
    assert conn.execute("SELECT status, details->>'blocks', ended_at >= started_at FROM extraction_run_stages WHERE run_id=%s AND stage='parse'", (rid,)).fetchone() == ("succeeded", "3", True)
    assert conn.execute("SELECT status FROM extraction_run_stages WHERE run_id=%s AND stage='draft'", (rid,)).fetchone() == ("skipped",)
    assert conn.execute("SELECT length(message), level, stage FROM extraction_run_logs WHERE run_id=%s", (rid,)).fetchone() == (4000, "info", "parse")


def test_finish_updates_only_running_rows_and_a_cancelled_run_is_never_overwritten(conn):
    (rid,) = queue(conn)
    s = PgStore(conn)
    s.claim_next()
    conn.execute("UPDATE extraction_runs SET status='cancelled' WHERE id=%s", (rid,))  # API cancelled it meanwhile
    s.finish(rid, "review", "o", "r", [], None)
    assert conn.execute("SELECT status, output_object_key FROM extraction_runs WHERE id=%s", (rid,)).fetchone() == ("cancelled", None)
    with pytest.raises(ValueError):
        s.finish(rid, "approved", None, None, [], None)
    (r2,) = queue(conn)
    s.claim_next()
    s.finish(r2, "cancelled", None, None, [], None)
    assert conn.execute("SELECT status, completed_at IS NOT NULL FROM extraction_runs WHERE id=%s", (r2,)).fetchone() == ("cancelled", True)


def test_cancel_requested_is_read_from_the_run_row(conn):
    (rid,) = queue(conn)
    s = PgStore(conn)
    s.claim_next()
    assert s.cancel_requested(rid) is False
    conn.execute("UPDATE extraction_runs SET cancel_requested_at = now() WHERE id=%s", (rid,))
    assert s.cancel_requested(rid) is True


def test_cancelled_run_end_to_end_through_run_once(conn):
    (rid,) = queue(conn)
    conn.execute("UPDATE extraction_runs SET cancel_requested_at = now() WHERE id=%s", (rid,))
    def pipeline(run, rep):
        with rep.stage("parse"):
            raise AssertionError("must not run")
    assert run_once(PgStore(conn), Puts(), pipeline)
    assert conn.execute("SELECT status FROM extraction_runs WHERE id=%s", (rid,)).fetchone() == ("cancelled",)
    assert [r[0] for r in conn.execute("SELECT status FROM extraction_run_stages WHERE run_id=%s AND stage <> 'upload' ORDER BY stage", (rid,)).fetchall()] == ["skipped"] * 4
    assert conn.execute("SELECT count(*) FROM extraction_run_logs WHERE run_id=%s AND message LIKE '%%cancelled by request%%'", (rid,)).fetchone()[0] == 1
