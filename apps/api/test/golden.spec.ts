import { describe, expect, it } from 'vitest';
import { dispatcherFor, flight, golden, registry } from './helpers.js';

describe.each(['defra', 'ademe'])('golden fixtures: %s', (name) => {
  const g = golden(name);
  const rel = registry.get(g.methodology, g.release)!;

  it('cites a source, is labelled derived, and references real factors', () => {
    expect(g.source_ref.source_id).toBeTruthy();
    expect(g.derived).toBe(true);
    expect(g.note).toMatch(/DERIVED/);
    for (const c of g.cases)
      expect(rel.release.factors.some((f) => f.id === c.factor_id)).toBe(true);
  });

  it.each(g.cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    const r = dispatcherFor(g).calculate(
      flight('g', { id: g.methodology, version: g.release }, c.item),
    );
    expect(r.status).toBe('success');
    expect(r.emissions!.value).toBeCloseTo(c.expected_kg, 9);
    expect(r.distance!.value).toBeCloseTo(c.distance_km, 9);
    expect(r.audit!.factor_references.map((f) => f.id)).toContain(c.factor_id);
  });
});
