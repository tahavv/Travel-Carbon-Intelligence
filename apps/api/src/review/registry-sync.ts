import type pg from 'pg';
import type { Registry } from '../methodologies/registry-loader.js';

// Mirrors Git registry releases into methodology_releases so review endpoints can refer to them by id.
// Git stays the source of truth: rows are inserted or have their status/package hash refreshed, never invented.
export async function syncRegistry(
  pool: pg.Pool,
  registry: Registry,
): Promise<number> {
  let n = 0;
  for (const id of registry.methodologyIds()) {
    for (const { release: r, packageHash } of registry.releases(id)) {
      const m = await pool.query(
        `INSERT INTO methodologies (key, name, activity_type, kind, publisher) VALUES ($1,$2,$3,'internal',$4)
         ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [
          r.methodology_id,
          r.name ?? r.methodology_id,
          r.activity_type,
          r.publisher,
        ],
      );
      const approved =
        r.status === 'approved' ||
        r.status === 'deprecated' ||
        r.status === 'withdrawn';
      await pool.query(
        `INSERT INTO methodology_releases (methodology_id, release, implementation_key, implementation_version, registry_path,
           package_hash, status, effective_from, effective_to, publication_date, license_review_status, approved_at, approved_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (methodology_id, release) DO UPDATE SET status = EXCLUDED.status, package_hash = EXCLUDED.package_hash`,
        [
          m.rows[0].id,
          String(r.release),
          r.implementation.key,
          r.implementation.version,
          `registry/${r.activity_type}/${r.methodology_id}/${r.release}.yaml`,
          packageHash,
          r.status,
          r.effective_from ?? null,
          r.effective_to ?? null,
          r.publication_date ?? null,
          r.license.review_status,
          approved ? new Date() : null,
          approved ? 'registry-git' : null,
        ],
      );
      n++;
    }
  }
  return n;
}
