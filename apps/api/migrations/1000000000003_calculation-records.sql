-- Up Migration
CREATE TABLE calculation_records (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL,
  item_id text NOT NULL,
  item_index integer NOT NULL,
  activity_type text NOT NULL,
  methodology_release_id uuid REFERENCES methodology_releases (id),
  provider_key text,
  provider_version text,
  implementation_version text,
  reference_release_ids uuid[] NOT NULL DEFAULT '{}',
  input_snapshot jsonb NOT NULL,
  result_snapshot jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('success', 'unsupported', 'unavailable', 'failed')),
  error_code text,
  client_id text,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, item_id),
  CHECK (methodology_release_id IS NULL OR provider_key IS NULL),
  CHECK (status <> 'success' OR (methodology_release_id IS NULL) <> (provider_key IS NULL))
);
CREATE UNIQUE INDEX calculation_records_idem ON calculation_records (client_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX calculation_records_request ON calculation_records (request_id);

CREATE FUNCTION calculation_records_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'calculation_records is append-only (% rejected)', TG_OP;
END $$;
CREATE TRIGGER calculation_records_no_change BEFORE UPDATE OR DELETE ON calculation_records
  FOR EACH ROW EXECUTE FUNCTION calculation_records_immutable();
CREATE TRIGGER calculation_records_no_truncate BEFORE TRUNCATE ON calculation_records
  FOR EACH STATEMENT EXECUTE FUNCTION calculation_records_immutable();

-- Down Migration
DROP TABLE calculation_records;
DROP FUNCTION calculation_records_immutable();
