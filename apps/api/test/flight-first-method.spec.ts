import { describe, expect, it } from 'vitest';
import { dispatcherFor, flight, golden, registry } from './helpers.js';

const g = golden('defra');
const d = dispatcherFor(g);
const leg = [{ origin: 'AAA', destination: 'BBB' }];

describe('first methodology end to end (dispatcher)', () => {
  it('returns result, provenance and audit for a pinned release', () => {
    const r = d.calculate(
      flight(
        'x',
        { id: 'defra', version: '2026' },
        { legs: leg, cabin_class: 'economy' },
      ),
    );
    expect(r).toMatchObject({
      status: 'success',
      methodology: {
        id: 'defra',
        version: '2026',
        implementation_version: '1.0.0',
      },
      emissions: {
        unit: 'kg',
        gas_basis: 'CO2e',
        lifecycle_scope: 'TTW',
        non_co2_included: false,
      },
    });
    expect(r.reference_data).toContain(
      registry.get('defra', '2026')!.packageHash,
    );
    expect(r.audit!.source_references.length).toBeGreaterThan(0);
    expect(r.audit!.calculation_steps).toHaveLength(1);
  });

  it('uses the latest approved release when unpinned', () => {
    const r = d.calculate(
      flight('x', { id: 'defra' }, { legs: leg, cabin_class: 'economy' }),
    );
    expect(r.methodology?.version).toBe('2026');
  });

  it('converts units and is deterministic', () => {
    const it1 = flight(
      'x',
      { id: 'defra' },
      { legs: leg, cabin_class: 'economy' },
    );
    const kg = d.calculate(it1).emissions!.value;
    const t = d.calculate(it1, 't');
    expect(t.emissions!.value).toBeCloseTo(kg / 1000, 12);
    expect(d.calculate(it1)).toEqual(d.calculate(it1));
  });

  it('sums multiple legs, each assigned its own haul', () => {
    const one = d.calculate(
      flight('x', { id: 'defra' }, { legs: leg, cabin_class: 'economy' }),
    );
    const two = d.calculate(
      flight(
        'x',
        { id: 'defra' },
        { legs: [...leg, ...leg], cabin_class: 'economy' },
      ),
    );
    expect(two.emissions!.value).toBeCloseTo(one.emissions!.value * 2, 9);
  });
});
