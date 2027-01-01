"""Postgres-backed run queue and stage reporting. Needs `pip install .[pg]` and DATABASE_URL."""
from __future__ import annotations

import json

from ingestion.runner import QueuedRun

CLAIM_LOCK = 7003  # advisory lock key: claims are serialised so max_parallel_runs cannot be exceeded


class PgStore:
    def __init__(self, conn, worker_id: str | None = None) -> None:  # conn: a psycopg connection
        self.conn, self.worker_id = conn, worker_id

    def _max_parallel(self) -> int:
        row = self.conn.execute("SELECT value FROM pipeline_settings WHERE key = 'max_parallel_runs'").fetchone()
        return int(row[0]) if row else 1

    def claim_next(self) -> QueuedRun | None:
        # The advisory lock serialises claims; SKIP LOCKED lets several workers poll without claiming one run twice.
        with self.conn.transaction(), self.conn.cursor() as cur:
            cur.execute("SELECT pg_advisory_xact_lock(%s)", (CLAIM_LOCK,))
            cur.execute("SELECT count(*) FROM extraction_runs WHERE status = 'running'")
            if cur.fetchone()[0] >= self._max_parallel():
                return None
            cur.execute(
                """UPDATE extraction_runs SET status = 'running', started_at = now()
                   WHERE id = (SELECT id FROM extraction_runs WHERE status = 'queued'
                               ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
                   RETURNING id::text, source_document_id::text, settings"""
            )
            row = cur.fetchone()
            if not row:
                return None
            cur.execute(
                """INSERT INTO extraction_run_stages (run_id, stage, status, started_at, ended_at, details)
                   SELECT %s, 'upload', 'succeeded', now(), now(),
                          jsonb_build_object('checksum', checksum_sha256, 'media_type', media_type)
                   FROM source_documents WHERE id = %s
                   ON CONFLICT (run_id, stage) DO NOTHING""",
                (row[0], row[1]),
            )
        return QueuedRun(row[0], row[1], row[2] or {})

    def heartbeat(self, worker_id: str | None = None) -> None:
        self.conn.execute(
            """INSERT INTO worker_heartbeats (worker_id, seen_at) VALUES (%s, now())
               ON CONFLICT (worker_id) DO UPDATE SET seen_at = now()""",
            (worker_id or self.worker_id,),
        )

    def stage_start(self, run_id: str, stage: str) -> None:
        self.conn.execute(
            """INSERT INTO extraction_run_stages (run_id, stage, status, started_at) VALUES (%s, %s, 'running', now())
               ON CONFLICT (run_id, stage) DO UPDATE SET status = 'running', started_at = now(), ended_at = NULL,
                                                         details = '{}'::jsonb""",
            (run_id, stage),
        )

    def stage_progress(self, run_id: str, stage: str, details: dict) -> None:
        self.conn.execute("UPDATE extraction_run_stages SET details = %s::jsonb WHERE run_id = %s AND stage = %s",
                          (json.dumps(details), run_id, stage))

    def stage_end(self, run_id: str, stage: str, status: str, details: dict) -> None:
        self.conn.execute(
            """INSERT INTO extraction_run_stages (run_id, stage, status, ended_at, details)
               VALUES (%s, %s, %s, now(), %s::jsonb)
               ON CONFLICT (run_id, stage) DO UPDATE SET status = EXCLUDED.status, ended_at = now(),
                                                         details = EXCLUDED.details""",
            (run_id, stage, status, json.dumps(details)),
        )

    def log(self, run_id: str, stage: str, level: str, message: str) -> None:
        self.conn.execute(
            "INSERT INTO extraction_run_logs (run_id, stage, level, message) VALUES (%s, %s, %s, %s)",
            (run_id, stage, level, message[:4000]),
        )

    def cancel_requested(self, run_id: str) -> bool:
        row = self.conn.execute("SELECT cancel_requested_at IS NOT NULL FROM extraction_runs WHERE id = %s", (run_id,)).fetchone()
        return bool(row and row[0])

    def finish(self, run_id, status, output_key, report_key, flags, error, model=None) -> None:
        if status not in ("review", "failed", "cancelled"):
            raise ValueError("The worker may only end a run in review, failed or cancelled")
        m = model or {}
        # WHERE status = 'running': a run already cancelled (or otherwise moved) is never overwritten.
        with self.conn.transaction():
            self.conn.execute(
                """UPDATE extraction_runs SET status = %s, output_object_key = %s, report_object_key = %s,
                   validation_flags = %s::jsonb, error_summary = %s, completed_at = now(),
                   model_provider = coalesce(%s, model_provider), model_name = coalesce(%s, model_name),
                   prompt_version = coalesce(%s, prompt_version), parser_version = coalesce(%s, parser_version)
                   WHERE id = %s AND status = 'running'""",
                (status, output_key, report_key, json.dumps(flags), error, m.get("provider"), m.get("name"),
                 m.get("prompt"), m.get("parser"), run_id),
            )


class PgChunkCache:
    """Completed chunk results, keyed by a hash of (source, prompt, model, chunk text): a retried or rerun
    run with the same inputs re-uses them instead of calling the model again."""

    def __init__(self, conn) -> None:
        self.conn = conn

    def get(self, key: str) -> dict | None:
        row = self.conn.execute("SELECT result FROM extraction_chunk_results WHERE chunk_key = %s", (key,)).fetchone()
        return row[0] if row else None

    def put(self, key: str, run_id: str, idx: int, result: dict) -> None:
        self.conn.execute(
            """INSERT INTO extraction_chunk_results (chunk_key, run_id, chunk_index, result) VALUES (%s, %s, %s, %s::jsonb)
               ON CONFLICT (chunk_key) DO NOTHING""", (key, run_id, idx, json.dumps(result)))
