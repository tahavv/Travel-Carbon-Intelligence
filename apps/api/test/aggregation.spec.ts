import type { ItemResult } from '@travel-emissions/contracts';
import { describe, expect, it } from 'vitest';
import { aggregate } from '../src/calculations/aggregation.js';

const ok = (
  id: string,
  value: number,
  over: Partial<NonNullable<ItemResult['emissions']>> = {},
): ItemResult => ({
  id,
  type: 'flight',
  status: 'success',
  emissions: {
    value,
    unit: 'kg',
    gas_basis: 'CO2e',
    lifecycle_scope: 'TTW',
    non_co2_included: false,
    ...over,
  },
  warnings: [],
  assumptions: [],
});
const failed = (id: string): ItemResult => ({
  id,
  type: 'flight',
  status: 'failed',
  error: { code: 'INVALID_INPUT', message: 'x' },
  warnings: [],
  assumptions: [],
});

describe('aggregate', () => {
  it('sums identical boundaries', () => {
    expect(aggregate([ok('a', 1), ok('b', 2)])).toMatchObject({
      aggregation_status: 'compatible',
      value: 3,
    });
  });
  it('is partial when some items are excluded', () => {
    expect(aggregate([ok('a', 1), failed('b')])).toMatchObject({
      aggregation_status: 'partial',
      value: 1,
    });
  });
  it('is incompatible only when known boundaries conflict', () => {
    const t = aggregate([ok('a', 1), ok('b', 2, { lifecycle_scope: 'WTW' })]);
    expect(t.aggregation_status).toBe('incompatible');
    expect(t.value).toBeUndefined();
  });
  it('is none_summable (not incompatible) when the only boundary is unknown', () => {
    const t = aggregate([ok('a', 86, { non_co2_included: 'unknown' })]);
    expect(t).toMatchObject({
      aggregation_status: 'none_summable',
      excluded_items: [{ id: 'a', reason: 'boundary contains "unknown"' }],
    });
    expect(t.value).toBeUndefined();
  });
  it('is none_summable when every item failed', () => {
    expect(aggregate([failed('a')]).aggregation_status).toBe('none_summable');
  });
});
