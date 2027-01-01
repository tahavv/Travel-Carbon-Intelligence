-- Up Migration
ALTER TABLE extraction_runs DROP CONSTRAINT extraction_runs_status_check;
ALTER TABLE extraction_runs ADD CONSTRAINT extraction_runs_status_check
  CHECK (status IN ('queued','running','failed','review','approved','rejected','cancelled'));
ALTER TABLE extraction_runs
  ADD COLUMN settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN parent_run_id uuid REFERENCES extraction_runs (id),
  ADD COLUMN cancel_requested_at timestamptz,
  ADD COLUMN started_at timestamptz,
  ADD COLUMN created_by text;

ALTER TABLE review_decisions
  ADD COLUMN approver_type text NOT NULL DEFAULT 'human' CHECK (approver_type IN ('human','ai')),
  ADD COLUMN checks text[] NOT NULL DEFAULT '{}';

CREATE TABLE extraction_run_stages (
  run_id uuid NOT NULL REFERENCES extraction_runs (id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('upload','parse','extract','validate','draft')),
  status text NOT NULL CHECK (status IN ('waiting','running','succeeded','failed','skipped')),
  started_at timestamptz,
  ended_at timestamptz,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (run_id, stage),
  CHECK (ended_at IS NULL OR started_at IS NULL OR ended_at >= started_at)
);
CREATE TABLE extraction_run_logs (
  seq bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES extraction_runs (id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('upload','parse','extract','validate','draft')),
  level text NOT NULL CHECK (level IN ('debug','info','warning','error')),
  message text NOT NULL CHECK (length(message) <= 4000),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX extraction_run_logs_run ON extraction_run_logs (run_id, seq);
CREATE TABLE value_decisions (
  run_id uuid NOT NULL REFERENCES extraction_runs (id) ON DELETE CASCADE,
  candidate_id text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('accept','reject','unknown')),
  approver text NOT NULL,
  approver_type text NOT NULL CHECK (approver_type IN ('human','ai')),
  checks text[] NOT NULL DEFAULT '{}',
  note text,
  version integer NOT NULL DEFAULT 1,
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, candidate_id),
  CHECK (approver_type <> 'ai' OR cardinality(checks) >= 1)
);
CREATE TABLE pipeline_settings (
  key text PRIMARY KEY CHECK (key IN ('default_model','default_prompt_version','ocr_enabled','max_parallel_runs')),
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE worker_heartbeats (
  worker_id text PRIMARY KEY,
  seen_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration
DROP TABLE worker_heartbeats;
DROP TABLE pipeline_settings;
DROP TABLE value_decisions;
DROP TABLE extraction_run_logs;
DROP TABLE extraction_run_stages;
ALTER TABLE review_decisions DROP COLUMN checks, DROP COLUMN approver_type;
ALTER TABLE extraction_runs
  DROP COLUMN created_by, DROP COLUMN started_at, DROP COLUMN cancel_requested_at,
  DROP COLUMN parent_run_id, DROP COLUMN settings;
ALTER TABLE extraction_runs DROP CONSTRAINT extraction_runs_status_check;
ALTER TABLE extraction_runs ADD CONSTRAINT extraction_runs_status_check
  CHECK (status IN ('queued','running','failed','review','approved','rejected'));
