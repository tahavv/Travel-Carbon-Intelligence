-- Up Migration
CREATE TABLE admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name text NOT NULL,
  password_hash text NOT NULL,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_sessions (
  token_hash text PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES admin_users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_sessions_admin ON admin_sessions (admin_id);
CREATE TABLE admin_audit_log (
  id bigserial PRIMARY KEY,
  actor text NOT NULL,
  action text NOT NULL CHECK (action IN ('source.upload','run.start','run.cancel','run.retry','run.rerun','value.decide','release.decide','release.publish','setting.change','admin.login')),
  object_type text NOT NULL,
  object_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_log_at ON admin_audit_log (at DESC);
CREATE INDEX admin_audit_log_object ON admin_audit_log (object_type, object_id);

-- Down Migration
DROP TABLE admin_audit_log;
DROP TABLE admin_sessions;
DROP TABLE admin_users;
