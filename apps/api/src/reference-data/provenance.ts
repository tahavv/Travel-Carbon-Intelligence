import type { AirportResolver } from './airport-resolver.js';

// Value for an item result's `reference_data` list, e.g. "airports:2026-12-31:sha256:ab12...".
export function airportProvenance(resolver: AirportResolver): string {
  const r = resolver.release;
  if (!r) throw new Error('No airport reference release is loaded');
  return `airports:${r.release}:sha256:${r.checksum}`;
}
