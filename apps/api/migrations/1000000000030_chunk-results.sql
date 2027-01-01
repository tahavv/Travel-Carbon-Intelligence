-- Up Migration
-- Completed per-chunk extraction results, so a retried or rerun extraction does not call the model again
-- for chunks it already finished. chunk_key hashes source + prompt + model + chunk text.
CREATE TABLE extraction_chunk_results (
  chunk_key text PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES extraction_runs (id) ON DELETE CASCADE,
  chunk_index integer NOT NULL CHECK (chunk_index >= 1),
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX extraction_chunk_results_run ON extraction_chunk_results (run_id, chunk_index);

-- Down Migration
DROP TABLE extraction_chunk_results;
