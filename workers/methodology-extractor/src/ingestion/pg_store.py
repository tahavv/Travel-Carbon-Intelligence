"""Postgres-backed run queue. Needs `pip install .[pg]` and DATABASE_URL."""
from __future__ import annotations

import json

from ingestion.runner import QueuedRun


class PgStore:
    def __init__(self, conn) -> None:  # a psycopg connection
        self.conn = conn

    def claim_next(self) -> QueuedRun | None:
        # SKIP LOCKED lets several workers poll the same table without claiming one run twice.
        with self.conn.transaction(), self.conn.cursor() as cur:
            cur.execute(
                """UPDATE extraction_runs SET status = 'running'
                   WHERE id = (SELECT id FROM extraction_runs WHERE status = 'queued'
                               ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
                   RETURNING id::text, source_document_id::text"""
            )
            row = cur.fetchone()
        return QueuedRun(row[0], row[1]) if row else None

    def finish(self, run_id, status, output_key, report_key, flags, error, model=None) -> None:
        if status not in ("review", "failed"):
            raise ValueError("The worker may only end a run in review or failed")
        m = model or {}
        with self.conn.transaction():
            self.conn.execute(
                """UPDATE extraction_runs SET status = %s, output_object_key = %s, report_object_key = %s,
                   validation_flags = %s::jsonb, error_summary = %s, completed_at = now(),
                   model_provider = coalesce(%s, model_provider), model_name = coalesce(%s, model_name),
                   prompt_version = coalesce(%s, prompt_version), parser_version = coalesce(%s, parser_version)
                   WHERE id = %s""",
                (status, output_key, report_key, json.dumps(flags), error, m.get("provider"), m.get("name"),
                 m.get("prompt"), m.get("parser"), run_id),
            )
