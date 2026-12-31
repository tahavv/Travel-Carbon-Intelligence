import { describe, expect, it } from 'vitest';
import { dispatcherFor, flight, golden } from './helpers.js';

const g = golden('defra');
const d = dispatcherFor(g);
const a = dispatcherFor(golden('ademe'));
const leg = [{ origin: 'AAA', destination: 'BBB' }];
const defra = { id: 'defra' };
const ademe = { id: 'ademe' };

const expectFail = (
  r: ReturnType<typeof d.calculate>,
  status: string,
  code: string,
) => {
  expect(r.status).toBe(status);
  expect(r.error?.code).toBe(code);
  expect(r.emissions).toBeUndefined();
};

describe('unsupported input: explicit errors, never a guessed number', () => {
  it('unknown methodology', () =>
    expectFail(
      d.calculate(flight('x', { id: 'nope' }, { legs: leg })),
      'unsupported',
      'UNKNOWN_METHODOLOGY',
    ));
  it('unknown release', () =>
    expectFail(
      d.calculate(flight('x', { id: 'defra', version: '1999' }, { legs: leg })),
      'unsupported',
      'METHODOLOGY_VERSION_NOT_FOUND',
    ));
  it('DEFRA: cabin not published for the haul (short-haul first)', () =>
    expectFail(
      d.calculate(flight('x', defra, { legs: leg, cabin_class: 'first' })),
      'unsupported',
      'UNSUPPORTED_INPUT_COMBINATION',
    ));
  it('DEFRA: unknown cabin name', () =>
    expectFail(
      d.calculate(flight('x', defra, { legs: leg, cabin_class: 'sofa' })),
      'failed',
      'INVALID_INPUT',
    ));
  it('DEFRA: unknown airport', () =>
    expectFail(
      d.calculate(
        flight('x', defra, { legs: [{ origin: 'AAA', destination: 'ZZZ' }] }),
      ),
      'failed',
      'REFERENCE_DATA_NOT_FOUND',
    ));
  it('ADEME: seat_band missing', () =>
    expectFail(
      a.calculate(flight('x', ademe, { legs: leg })),
      'failed',
      'INVALID_INPUT',
    ));
  it('ADEME: no published factor for this seat band and distance (20-50 seats at 2224 km)', () =>
    expectFail(
      a.calculate(
        flight('x', ademe, {
          legs: [{ origin: 'AAA', destination: 'EEE', seat_band: '20-50' }],
        }),
      ),
      'unsupported',
      'UNSUPPORTED_INPUT_COMBINATION',
    ));
  it('ADEME: below 500 km, jet vs turboprop must be chosen when both are published', () => {
    const legs = (p?: 'jet') => [
      {
        origin: 'BBB',
        destination: 'CCC',
        seat_band: '51-100' as const,
        ...(p ? { propulsion: p } : {}),
      },
    ];
    expectFail(
      a.calculate(flight('x', ademe, { legs: legs() })),
      'failed',
      'INVALID_INPUT',
    );
    expect(a.calculate(flight('x', ademe, { legs: legs('jet') })).status).toBe(
      'success',
    );
  });
  it('DEFRA: country missing from the haul table is rejected, not guessed', () => {
    const ad = dispatcherFor({
      ...g,
      airports: [
        ...g.airports,
        {
          iata: 'AND',
          icao: null,
          name: 'Test Andorra (synthetic)',
          latitude: 1,
          longitude: 1,
          country: 'AD',
          region: null,
          status: 'active',
        },
      ],
    });
    expectFail(
      ad.calculate(
        flight('x', defra, { legs: [{ origin: 'AAA', destination: 'AND' }] }),
      ),
      'unsupported',
      'UNSUPPORTED_INPUT_COMBINATION',
    );
  });
  it('ADEME: cabin_class is reported as unused, not silently applied', () => {
    const r = a.calculate(
      flight('x', ademe, {
        legs: [{ origin: 'AAA', destination: 'BBB', seat_band: '101-220' }],
        cabin_class: 'business',
      }),
    );
    expect(r.warnings.join()).toMatch(/cabin_class was not used/);
  });
});
