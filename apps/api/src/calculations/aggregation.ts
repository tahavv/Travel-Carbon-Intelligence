import type { ItemResult } from '@travel-emissions/contracts';

export interface Total {
  aggregation_status:
    'compatible' | 'partial' | 'incompatible' | 'none_summable';
  value?: number;
  unit?: 'g' | 'kg' | 't';
  gas_basis?: string;
  lifecycle_scope?: string;
  included_item_ids?: string[];
  excluded_items?: { id: string; reason: string }[];
}

// A total is only ever a sum of results with identical unit, gas basis, lifecycle scope and
// non-CO2 treatment, none of them "unknown". Anything else is excluded and listed, never mixed.
export function aggregate(items: ItemResult[]): Total {
  const excluded: { id: string; reason: string }[] = [];
  const ok = items.filter((i) => {
    if (i.status === 'success' && i.emissions) return true;
    excluded.push({
      id: i.id,
      reason: `item ${i.status}: ${i.error?.code ?? 'no result'}`,
    });
    return false;
  });
  const key = (i: ItemResult) => {
    const e = i.emissions!;
    return [
      e.unit,
      e.gas_basis,
      e.lifecycle_scope,
      String(e.non_co2_included),
    ].join('|');
  };
  const unknown = (i: ItemResult) => key(i).includes('unknown');
  const known = ok.filter((i) => {
    if (!unknown(i)) return true;
    excluded.push({ id: i.id, reason: 'boundary contains "unknown"' });
    return false;
  });
  const groups = new Map<string, ItemResult[]>();
  for (const i of known) groups.set(key(i), [...(groups.get(key(i)) ?? []), i]);
  // Nothing to add up (all items failed or have an unknown boundary): not a conflict.
  if (groups.size === 0)
    return { aggregation_status: 'none_summable', excluded_items: excluded };
  if (groups.size > 1) {
    for (const i of known)
      excluded.push({ id: i.id, reason: 'boundary differs from other items' });
    return { aggregation_status: 'incompatible', excluded_items: excluded };
  }
  const [grp] = [...groups.values()];
  const e = grp[0].emissions!;
  return {
    aggregation_status: excluded.length ? 'partial' : 'compatible',
    value: grp.reduce((s, i) => s + i.emissions!.value, 0),
    unit: e.unit,
    gas_basis: e.gas_basis,
    lifecycle_scope: e.lifecycle_scope,
    included_item_ids: grp.map((i) => i.id),
    ...(excluded.length ? { excluded_items: excluded } : {}),
  };
}
