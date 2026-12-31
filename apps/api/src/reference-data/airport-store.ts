import type pg from 'pg';
import type { Airport } from '@travel-emissions/contracts';

export const OURAIRPORTS_URL =
  'https://davidmegginson.github.io/ourairports-data/airports.csv';

export interface ReferenceRelease {
  id: string;
  release: string;
  checksum: string;
}

// Inserts one immutable release. Re-importing identical content is a no-op; different content under
// an existing release label is refused.
export async function insertAirportRelease(
  pool: pg.Pool,
  release: string,
  checksum: string,
  airports: Airport[],
): Promise<{ id: string; created: boolean }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT id, checksum_sha256 FROM reference_data_releases WHERE dataset = $1 AND release = $2',
      ['airports', release],
    );
    if (existing.rowCount) {
      if (existing.rows[0].checksum_sha256 !== checksum)
        throw new Error(
          `Release "${release}" already exists with different content; use a new release label`,
        );
      await client.query('ROLLBACK');
      return { id: existing.rows[0].id, created: false };
    }
    const { rows } = await client.query(
      `INSERT INTO reference_data_releases (dataset, release, source_url, checksum_sha256, license_review_status)
       VALUES ('airports', $1, $2, $3, 'approved') RETURNING id`,
      [release, OURAIRPORTS_URL, checksum],
    );
    const id: string = rows[0].id;
    const col = <K extends keyof Airport>(k: K) => airports.map((a) => a[k]);
    await client.query(
      `INSERT INTO airports (reference_release_id, iata, icao, name, latitude, longitude, country, region, status)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::float8[], $6::float8[], $7::text[], $8::text[], $9::text[])`,
      [
        id,
        col('iata'),
        col('icao'),
        col('name'),
        col('latitude'),
        col('longitude'),
        col('country'),
        col('region'),
        col('status'),
      ],
    );
    await client.query('COMMIT');
    return { id, created: true };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// The API serves the most recently loaded release.
export async function loadLatestAirports(
  pool: pg.Pool,
): Promise<{ release?: ReferenceRelease; airports: Airport[] }> {
  const rel = await pool.query(
    "SELECT id, release, checksum_sha256 FROM reference_data_releases WHERE dataset = 'airports' ORDER BY loaded_at DESC LIMIT 1",
  );
  if (!rel.rowCount) return { airports: [] };
  const { id, release, checksum_sha256 } = rel.rows[0];
  const { rows } = await pool.query(
    'SELECT iata, icao, name, latitude, longitude, country, region, status FROM airports WHERE reference_release_id = $1',
    [id],
  );
  return {
    release: { id, release, checksum: checksum_sha256 },
    airports: rows,
  };
}
