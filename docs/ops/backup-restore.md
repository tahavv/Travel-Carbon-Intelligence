# Backup and restore

Status: written, **not yet exercised against a production-like instance**. Run the restore drill below once before go-live and record the date in `readiness-review.md`.

## What must be backed up

| Data | Where | Why it matters |
|---|---|---|
| PostgreSQL | `calculation_records` (append-only audit history), releases, reference data, review decisions, API keys (hashes) | Cannot be rebuilt: calculation history and approvals |
| Object storage | bucket `source-documents` (originals, extraction drafts/reports) | Evidence for every approved factor; checksum-addressed |
| Git registry | `registry/`, `sources/manifests/` | Already in Git; `registry:sync` rebuilds release rows from it |

Not backed up (rebuildable): `sources/files/` cache (re-download from manifests), the airport table (`airports:import`).

## PostgreSQL

```bash
# nightly, custom format, compressed
pg_dump "$DATABASE_URL" --format=custom --file=travel_emissions_$(date +%F).dump
# restore into an empty database
createdb travel_emissions_restore
pg_restore --dbname=travel_emissions_restore --no-owner travel_emissions_2027-01-01.dump
```

Use point-in-time recovery (WAL archiving) if the host offers it: the append-only trigger does not protect against a dropped database.

## Object storage

Use the provider's bucket versioning and cross-region copy. For the local SeaweedFS: stop writes, copy the `object-data` volume. Verify after restore: every `source_documents.object_key` exists and its SHA-256 equals `checksum_sha256`.

## Restore drill (after any restore)

1. `pnpm db:migrate` reports nothing to apply.
2. `pnpm registry:sync` changes no approved row (hashes match `registry/PUBLISHED.lock.json`).
3. Pick 3 stored calculations: `GET /v1/calculations/{id}/replay` returns `matches: true` for approved releases.
4. Count rows of `calculation_records` equals the source count at backup time.
5. Try `UPDATE calculation_records ...` in a transaction and roll back: must raise "append-only".

## Targets (decide with the owner before launch)

RPO 24 h (nightly dump) or better with WAL; RTO 4 h. These are proposals, not commitments.
