import { describe, expect, it } from 'vitest';
import type { Airport } from '@travel-emissions/contracts';
import { AirportResolver } from './airport-resolver.js';
import { airportProvenance } from './provenance.js';

// SYNTHETIC airports for resolver behaviour only.
const a = (over: Partial<Airport>): Airport => ({
  iata: null,
  icao: null,
  name: 'X',
  latitude: 0,
  longitude: 0,
  country: null,
  region: null,
  status: 'active',
  ...over,
});
const alpha = a({ iata: 'AAA', icao: 'AAAA', name: 'Alpha International' });
const beta = a({ iata: 'BBB', icao: 'BBBB', name: 'Beta Field' });
const closed = a({ icao: 'CCCC', name: 'Gamma Strip', status: 'closed' });
const release = { id: 'r1', release: '2026-12-31', checksum: 'abc' };
const resolver = new AirportResolver([alpha, beta, closed], release);

describe('resolve', () => {
  it('resolves IATA and ICAO codes case-insensitively', () => {
    expect(resolver.resolve('aaa')).toEqual({ ok: true, airport: alpha });
    expect(resolver.resolve(' BBBB ')).toEqual({ ok: true, airport: beta });
  });
  it('reports invalid codes explicitly', () => {
    for (const bad of ['', 'AA', 'AAAAA', 'A-A'])
      expect(resolver.resolve(bad)).toEqual({
        ok: false,
        error: 'INVALID_CODE',
      });
  });
  it('reports unknown codes', () => {
    expect(resolver.resolve('ZZZ')).toEqual({ ok: false, error: 'NOT_FOUND' });
  });
  it('reports a code matching several airports as ambiguous', () => {
    const dup = new AirportResolver([alpha, a({ iata: 'AAA', name: 'Other' })]);
    expect(dup.resolve('AAA')).toEqual({ ok: false, error: 'AMBIGUOUS' });
  });
  it('returns closed airports with their status so the caller decides', () => {
    expect(resolver.resolve('CCCC')).toMatchObject({
      ok: true,
      airport: { status: 'closed' },
    });
  });
});

describe('search', () => {
  it('ranks exact code, then code prefix, then name', () => {
    const r = new AirportResolver([
      a({ iata: 'ABC', name: 'Zed' }),
      a({ iata: 'ABD', name: 'Abcde Field' }),
      a({ icao: 'XXXX', name: 'Has abc inside' }),
    ]);
    expect(r.search('abc', 10).map((x) => x.name)).toEqual([
      'Zed',
      'Abcde Field',
      'Has abc inside',
    ]);
  });
  it('honours the limit', () => {
    expect(resolver.search('a', 1)).toHaveLength(1);
  });
});

describe('provenance', () => {
  it('names the dataset, release and checksum', () => {
    expect(airportProvenance(resolver)).toBe('airports:2026-12-31:sha256:abc');
  });
  it('refuses to report provenance when no release is loaded', () => {
    expect(() => airportProvenance(new AirportResolver([]))).toThrow();
    expect(new AirportResolver([]).loaded).toBe(false);
  });
});
