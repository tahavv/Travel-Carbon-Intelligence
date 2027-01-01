import { Inject, Injectable } from '@nestjs/common';
import { parseItem, type ItemResult } from '@travel-emissions/contracts';
import type pg from 'pg';
import { ApiError } from '../common/errors.js';
import { PG_POOL } from '../review/review.tokens.js';

export const CALCULATION_RECORDS = Symbol('CALCULATION_RECORDS');

export interface StoredRecord {
  id: string;
  request_id: string;
  item_id: string;
  input_snapshot: Record<string, unknown>;
  result_snapshot: ItemResult;
  status: ItemResult['status'];
  methodology_release_id: string | null;
  provider_key: string | null;
  reference_release_ids: string[];
  created_at: Date;
}

export interface RecordStore {
  save(
    requestId: string,
    raw: unknown[],
    results: ItemResult[],
    clientId?: string,
  ): Promise<void>;
  // With a clientId only that client's records are visible (tenant boundary, ADR 0006).
  load(requestId: string, clientId?: string): Promise<StoredRecord[]>;
}

// "airports:<release>:sha256:<checksum>" (see airportProvenance) -> [dataset, release, checksum]
const refParts = (s: string) => {
  const m = /^([a-z_]+):(.+):sha256:([0-9a-f]+)$/.exec(s);
  return m ? [m[1], m[2], m[3]] : undefined;
};

@Injectable()
export class CalculationRecordRepository implements RecordStore {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  async save(
    requestId: string,
    raw: unknown[],
    results: ItemResult[],
    clientId?: string,
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const seen = new Map<string, number>();
      for (const [i, r] of results.entries()) {
        // External provider results are not retained until their terms are confirmed (ADR 0005).
        if (r.status === 'success' && r.methodology?.provider) continue;
        const n = (seen.get(r.id) ?? 0) + 1;
        seen.set(r.id, n);
        const parsed = parseItem(raw[i]);
        // Rejected input is never stored verbatim (ADR 0005).
        const input = parsed.ok ? parsed.item : { type: r.type };
        let releaseId: string | null = null;
        const refIds: string[] = [];
        if (r.status === 'success') {
          const { rows } = await client.query(
            `SELECT r.id FROM methodology_releases r JOIN methodologies m ON m.id = r.methodology_id
             WHERE m.key = $1 AND r.release = $2`,
            [r.methodology?.id, r.methodology?.version],
          );
          if (!rows[0])
            throw new ApiError(
              500,
              'INTERNAL_ERROR',
              `Release ${r.methodology?.id}/${r.methodology?.version} is not in the database; run registry:sync`,
            );
          releaseId = rows[0].id;
          for (const s of r.reference_data ?? []) {
            const p = refParts(s);
            if (!p) continue;
            const ref = await client.query(
              'SELECT id FROM reference_data_releases WHERE dataset=$1 AND release=$2 AND checksum_sha256=$3',
              p,
            );
            if (ref.rows[0]) refIds.push(ref.rows[0].id);
          }
        }
        await client.query(
          `INSERT INTO calculation_records
             (id, request_id, item_id, item_index, activity_type, methodology_release_id, implementation_version,
              reference_release_ids, input_snapshot, result_snapshot, status, error_code, client_id)
           VALUES (gen_random_uuid(), $1, $2, $11, $3, $4, $5, $6, $7, $8, $9, $10, $12)`,
          [
            requestId,
            n === 1 ? r.id : `${r.id}#${n}`,
            r.type,
            releaseId,
            r.methodology?.implementation_version ?? null,
            refIds,
            JSON.stringify(input),
            JSON.stringify(r),
            r.status,
            r.error?.code ?? null,
            i,
            clientId ?? null,
          ],
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  async load(requestId: string, clientId?: string): Promise<StoredRecord[]> {
    const { rows } = await this.pool.query<StoredRecord>(
      `SELECT * FROM calculation_records WHERE request_id = $1
         AND ($2::text IS NULL OR client_id = $2) ORDER BY item_index`,
      [requestId, clientId ?? null],
    );
    return rows;
  }
}
