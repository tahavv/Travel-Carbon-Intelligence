-- Up Migration
CREATE TABLE methodologies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  activity_type text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('internal', 'external_provider')),
  publisher text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE methodology_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  methodology_id uuid NOT NULL REFERENCES methodologies (id),
  release text NOT NULL,
  implementation_key text NOT NULL,
  implementation_version text NOT NULL,
  registry_path text NOT NULL,
  package_hash text NOT NULL,
  source_manifest_hash text,
  status text NOT NULL CHECK (status IN ('draft', 'review', 'approved', 'deprecated', 'withdrawn')),
  effective_from date,
  effective_to date,
  publication_date date,
  license_review_status text NOT NULL CHECK (license_review_status IN ('pending', 'approved', 'restricted', 'rejected')),
  approved_at timestamptz,
  approved_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (methodology_id, release),
  CONSTRAINT approved_requires_approval CHECK (
    status <> 'approved'
    OR (approved_at IS NOT NULL AND approved_by IS NOT NULL AND license_review_status IN ('approved', 'restricted'))
  )
);

CREATE TABLE source_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher text NOT NULL,
  title text NOT NULL,
  publication_year integer,
  source_url text,
  object_key text NOT NULL,
  checksum_sha256 text NOT NULL UNIQUE,
  media_type text NOT NULL CHECK (media_type IN ('pdf', 'xlsx', 'csv', 'html')),
  license_identifier text,
  license_url text,
  license_review_status text NOT NULL CHECK (license_review_status IN ('pending', 'approved', 'restricted', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- extraction_run_id gets its foreign key when extraction_runs is created (task T106).
CREATE TABLE review_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  extraction_run_id uuid NOT NULL,
  methodology_release_id uuid REFERENCES methodology_releases (id),
  reviewer text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approve', 'reject', 'request_changes')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration
DROP TABLE review_decisions;
DROP TABLE source_documents;
DROP TABLE methodology_releases;
DROP TABLE methodologies;
