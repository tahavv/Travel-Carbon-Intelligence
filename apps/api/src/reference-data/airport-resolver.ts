import type { Airport } from '@travel-emissions/contracts';
import type { ReferenceRelease } from './airport-store.js';

export type ResolveResult =
  | { ok: true; airport: Airport }
  | { ok: false; error: 'INVALID_CODE' | 'NOT_FOUND' | 'AMBIGUOUS' };

// In-memory view of one airport reference release. Lookup by IATA (3) or ICAO (4) code.
export class AirportResolver {
  private readonly byIata = new Map<string, Airport[]>();
  private readonly byIcao = new Map<string, Airport[]>();

  constructor(
    readonly airports: Airport[],
    readonly release?: ReferenceRelease,
  ) {
    for (const a of airports) {
      if (a.iata)
        this.byIata.set(a.iata, [...(this.byIata.get(a.iata) ?? []), a]);
      if (a.icao)
        this.byIcao.set(a.icao, [...(this.byIcao.get(a.icao) ?? []), a]);
    }
  }

  get loaded(): boolean {
    return this.release !== undefined && this.airports.length > 0;
  }

  resolve(code: string): ResolveResult {
    const c = code.trim().toUpperCase();
    if (!/^(?:[A-Z0-9]{3}|[A-Z0-9]{4})$/.test(c))
      return { ok: false, error: 'INVALID_CODE' };
    const matches = (c.length === 3 ? this.byIata : this.byIcao).get(c) ?? [];
    if (matches.length === 0) return { ok: false, error: 'NOT_FOUND' };
    if (matches.length > 1) return { ok: false, error: 'AMBIGUOUS' };
    return { ok: true, airport: matches[0] };
  }

  // Exact code matches first, then code prefixes, then name substrings.
  search(q: string, limit: number): Airport[] {
    const needle = q.trim().toUpperCase();
    const rank = (a: Airport): number => {
      if (a.iata === needle || a.icao === needle) return 0;
      if (a.iata?.startsWith(needle) || a.icao?.startsWith(needle)) return 1;
      return a.name.toUpperCase().includes(needle) ? 2 : 3;
    };
    return this.airports
      .map((a) => ({ a, r: rank(a) }))
      .filter((x) => x.r < 3)
      .sort((x, y) => x.r - y.r || x.a.name.localeCompare(y.a.name))
      .slice(0, limit)
      .map((x) => x.a);
  }
}
