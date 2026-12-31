-- Up Migration
CREATE TABLE reference_data_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset text NOT NULL,
  release text NOT NULL,
  source_url text NOT NULL,
  checksum_sha256 text NOT NULL,
  license_review_status text NOT NULL CHECK (license_review_status IN ('pending', 'approved', 'restricted', 'rejected')),
  loaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dataset, release)
);

CREATE TABLE airports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_release_id uuid NOT NULL REFERENCES reference_data_releases (id),
  iata text CHECK (iata ~ '^[A-Z0-9]{3}$'),
  icao text CHECK (icao ~ '^[A-Z0-9]{4}$'),
  name text NOT NULL,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  country text,
  region text,
  status text NOT NULL CHECK (status IN ('active', 'closed', 'unknown')),
  CHECK (iata IS NOT NULL OR icao IS NOT NULL)
);
-- Codes are unique within a release so a code never resolves ambiguously.
CREATE UNIQUE INDEX airports_release_iata ON airports (reference_release_id, iata) WHERE iata IS NOT NULL;
CREATE UNIQUE INDEX airports_release_icao ON airports (reference_release_id, icao) WHERE icao IS NOT NULL;

-- Down Migration
DROP TABLE airports;
DROP TABLE reference_data_releases;
