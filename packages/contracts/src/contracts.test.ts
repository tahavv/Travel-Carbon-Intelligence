import { describe, expect, it } from 'vitest';
import {
  CalculationRequestEnvelopeSchema,
  ItemResultSchema,
  MethodologyRefSchema,
  parseItem,
} from './index.js';

const flight = {
  id: 'f1',
  type: 'flight',
  methodology: { id: 'some-method' },
  legs: [{ origin: 'AAA', destination: 'BBB' }],
  passengers: 1,
};

describe('envelope', () => {
  it('accepts a minimal envelope and applies option defaults', () => {
    const r = CalculationRequestEnvelopeSchema.parse({
      items: [flight],
      options: {},
    });
    expect(r.options).toEqual({ carbon_unit: 'kg', include_audit: false });
  });
  it.each([
    ['not an object', 'x'],
    ['missing items', {}],
    ['empty items', { items: [] }],
    ['too many items', { items: Array(101).fill({}) }],
    ['unknown top-level field', { items: [flight], extra: 1 }],
    ['bad unit', { items: [flight], options: { carbon_unit: 'lb' } }],
  ])('rejects %s', (_n, body) => {
    expect(CalculationRequestEnvelopeSchema.safeParse(body).success).toBe(
      false,
    );
  });
  it('does not validate items at envelope level (item-level failure, decision A1)', () => {
    expect(
      CalculationRequestEnvelopeSchema.safeParse({
        items: [{ nonsense: true }],
      }).success,
    ).toBe(true);
  });
});

describe('parseItem', () => {
  it('accepts a valid flight item', () => {
    expect(parseItem(flight).ok).toBe(true);
  });
  it('rejects a missing methodology as INVALID_INPUT', () => {
    const { methodology: _m, ...noMethod } = flight;
    const r = parseItem(noMethod);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('INVALID_INPUT');
  });
  it('reports an unknown activity type distinctly', () => {
    const r = parseItem({ ...flight, type: 'teleport' });
    expect(r.ok === false && r.error.code).toBe('UNKNOWN_ACTIVITY_TYPE');
  });
  it.each([
    ['zero passengers', { passengers: 0 }],
    ['fractional passengers', { passengers: 1.5 }],
    ['no legs', { legs: [] }],
    ['bad airport code', { legs: [{ origin: 'A1', destination: 'BBB' }] }],
    ['bad date', { travel_date: '2026-13-40' }],
  ])('rejects %s', (_n, patch) => {
    expect(parseItem({ ...flight, ...patch }).ok).toBe(false);
  });
});

describe('methodology ref', () => {
  it('requires a normalised id and accepts an optional version pin', () => {
    expect(MethodologyRefSchema.safeParse({ id: 'Ademe' }).success).toBe(false);
    expect(
      MethodologyRefSchema.safeParse({ id: 'ademe', version: '2025.1' })
        .success,
    ).toBe(true);
  });
});

describe('result contract', () => {
  const base = { id: 'f1', type: 'flight', warnings: [], assumptions: [] };
  const emissions = {
    value: 1,
    unit: 'kg',
    gas_basis: 'unknown',
    lifecycle_scope: 'unknown',
    non_co2_included: 'unknown',
  };
  it('never allows a number on a non-success item', () => {
    expect(
      ItemResultSchema.safeParse({ ...base, status: 'unsupported', emissions })
        .success,
    ).toBe(false);
    expect(
      ItemResultSchema.safeParse({ ...base, status: 'success', emissions })
        .success,
    ).toBe(true);
  });
});
