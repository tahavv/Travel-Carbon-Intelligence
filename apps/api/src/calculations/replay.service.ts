import { Inject, Injectable } from '@nestjs/common';
import { parseItem, type ItemResult } from '@travel-emissions/contracts';
import { ApiError } from '../common/errors.js';
import { DispatcherService } from '../methodologies/dispatcher.service.js';
import { REGISTRY } from '../methodologies/methodologies.controller.js';
import type { Registry } from '../methodologies/registry-loader.js';
import {
  CALCULATION_RECORDS,
  type RecordStore,
  type StoredRecord,
} from './calculation-record.repository.js';

export interface ReplayItem {
  id: string;
  mode: 'recomputed' | 'stored_only';
  reason?: string;
  stored: ItemResult;
  recomputed?: ItemResult;
  matches?: boolean;
}

// jsonb does not keep key order, so compare with sorted keys.
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x).sort(([a], [b]) => a.localeCompare(b)),
        )
      : x,
  );
const pick = (r: ItemResult) =>
  canon([r.status, r.emissions, r.distance, r.methodology]);
const same = (a: ItemResult, b: ItemResult) => pick(a) === pick(b);

@Injectable()
export class ReplayService {
  constructor(
    @Inject(CALCULATION_RECORDS) private readonly store: RecordStore,
    @Inject(DispatcherService) private readonly dispatcher: DispatcherService,
    @Inject(REGISTRY) private readonly registry: Registry,
  ) {}

  async records(requestId: string, clientId?: string): Promise<StoredRecord[]> {
    const rows = await this.store.load(requestId, clientId);
    if (!rows.length)
      throw new ApiError(404, 'NOT_FOUND', `No calculation "${requestId}"`);
    return rows;
  }

  // approved release: recompute with the release pinned to the stored version.
  // deprecated / withdrawn / unknown release / non-success: return the stored result, never recompute (D1).
  async replay(requestId: string, clientId?: string): Promise<ReplayItem[]> {
    const out: ReplayItem[] = [];
    for (const row of await this.records(requestId, clientId)) {
      const stored = row.result_snapshot;
      const m = stored.methodology;
      const rel =
        m?.version !== undefined
          ? this.registry.get(m.id, m.version)
          : undefined;
      const parsed = parseItem(row.input_snapshot);
      if (
        stored.status !== 'success' ||
        !parsed.ok ||
        rel?.release.status !== 'approved'
      ) {
        out.push({
          id: stored.id,
          mode: 'stored_only',
          reason:
            stored.status !== 'success'
              ? `stored outcome was ${stored.status}`
              : rel
                ? `release is ${rel.release.status}`
                : 'release not in registry',
          stored,
        });
        continue;
      }
      const item = {
        ...parsed.item,
        methodology: { ...parsed.item.methodology, version: m!.version },
      };
      const recomputed = await this.dispatcher.calculateAsync(
        item,
        stored.emissions!.unit,
      );
      out.push({
        id: stored.id,
        mode: 'recomputed',
        stored,
        recomputed,
        matches: same(stored, recomputed),
      });
    }
    return out;
  }
}
