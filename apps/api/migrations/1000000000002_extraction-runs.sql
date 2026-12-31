-- Up Migration
CREATE TABLE extraction_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_document_id uuid NOT NULL REFERENCES source_documents (id),
  parser_version text,
  model_provider text,
  model_name text,
  prompt_version text,
  schema_version text NOT NULL DEFAULT '1.0',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'failed', 'review', 'approved', 'rejected')),
  output_object_key text,
  report_object_key text,
  validation_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  error_summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX extraction_runs_queue ON extraction_runs (created_at) WHERE status = 'queued';

ALTER TABLE review_decisions
  ADD CONSTRAINT review_decisions_extraction_run_fk FOREIGN KEY (extraction_run_id) REFERENCES extraction_runs (id);

-- Down Migration
ALTER TABLE review_decisions DROP CONSTRAINT review_decisions_extraction_run_fk;
DROP TABLE extraction_runs;
