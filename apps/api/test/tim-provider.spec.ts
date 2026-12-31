import { describe, expect, it, vi } from 'vitest';
import { flight } from './helpers.js';
import { TimAdapter } from '../src/providers/tim/tim.adapter.js';
import { DispatcherService } from '../src/methodologies/dispatcher.service.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { Registry } from '../src/methodologies/registry-loader.js';
import { registry, golden } from './helpers.js';

// Success payload is the example published in the TIM documentation
// (https://developers.google.com/travel/impact-model), flight LX 52 ZRH-BOS, model 3.0.0 (20260727).
const DOC_RESPONSE = {
  modelVersion: { major: 3, minor: 0, patch: 0, dated: '20260727' },
  flightEmissions: [
    {
      source: 'TIM',
      contrailsImpactBucket: 'CONTRAILS_IMPACT_MODERATE',
      emissionsGramsPerPax: {
        first: 1590510,
        business: 1272408,
        premiumEconomy: 477153,
        economy: 318102,
      },
    },
  ],
};

const item = (extra = {}) =>
  flight(
    't',
    { id: 'tim' },
    {
      legs: [
        {
          origin: 'ZRH',
          destination: 'BOS',
          operating_carrier: 'LX',
          flight_number: 52,
        },
      ],
      travel_date: '2027-06-22',
      cabin_class: 'economy',
      passengers: 2,
      ...extra,
    },
  );
const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const fast = { timeoutMs: 50, retries: 2, baseDelayMs: 0 };
const adapter = (f: typeof fetch, key: string | undefined | null = 'k') =>
  new TimAdapter(key ?? undefined, 'http://tim.test', f, fast, async () => {});

function dispatcher(a: TimAdapter) {
  return new DispatcherService(
    registry,
    new AirportResolver(golden('defra').airports, {
      id: 'f',
      release: 'f',
      checksum: 'f',
    }),
    [a],
  );
}

describe('TIM provider adapter (mocked HTTP)', () => {
  it('success: converts grams per pax x passengers, with provider provenance', async () => {
    const f = vi.fn(() => json(DOC_RESPONSE));
    const r = await dispatcher(adapter(f as never)).calculateAsync(item());
    expect(r.status).toBe('success');
    expect(r.emissions).toMatchObject({
      value: expect.closeTo(636.204, 9),
      unit: 'kg',
      gas_basis: 'CO2e',
      lifecycle_scope: 'WTW',
      non_co2_included: true,
    });
    expect(r.methodology).toEqual({
      id: 'tim',
      provider: 'google-tim',
      provider_version: '3.0.0 (20260727)',
    });
    expect(r.assumptions.join()).toMatch(/CC BY-SA 4.0/);
    expect(
      JSON.parse(
        (f.mock.calls[0] as unknown as [string, { body: string }])[1].body,
      ).flights[0],
    ).toMatchObject({
      operatingCarrierCode: 'LX',
      flightNumber: 52,
      departureDate: { year: 2027, month: 6, day: 22 },
    });
  });

  it('a leg without an estimate is unsupported, never a number', async () => {
    const r = await dispatcher(
      adapter((() =>
        json({
          modelVersion: DOC_RESPONSE.modelVersion,
          flightEmissions: [{}],
        })) as never),
    ).calculateAsync(item());
    expect(r).toMatchObject({
      status: 'unsupported',
      error: { code: 'UNSUPPORTED_INPUT_COMBINATION' },
    });
    expect(r.emissions).toBeUndefined();
  });

  it('provider validation error (status code 3) is a failed item', async () => {
    const body = {
      modelVersion: DOC_RESPONSE.modelVersion,
      flightEmissions: [{ errors: [{ code: 3, message: 'bad airport' }] }],
    };
    const r = await dispatcher(
      adapter((() => json(body)) as never),
    ).calculateAsync(item());
    expect(r).toMatchObject({
      status: 'failed',
      error: { code: 'INVALID_INPUT' },
    });
  });

  it('retries a transient 503 then succeeds', async () => {
    const f = vi
      .fn()
      .mockImplementationOnce(() => json({}, 503))
      .mockImplementation(() => json(DOC_RESPONSE));
    const r = await dispatcher(adapter(f as never)).calculateAsync(item());
    expect(r.status).toBe('success');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('persistent 503 is unavailable after bounded retries', async () => {
    const f = vi.fn(() => json({}, 503));
    const r = await dispatcher(adapter(f as never)).calculateAsync(item());
    expect(r).toMatchObject({
      status: 'unavailable',
      error: { code: 'PROVIDER_UNAVAILABLE' },
    });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('timeout is unavailable', async () => {
    const f = ((_u: string, o: { signal: AbortSignal }) =>
      new Promise((_res, rej) =>
        o.signal.addEventListener('abort', () =>
          rej(Object.assign(new Error('x'), { name: 'AbortError' })),
        ),
      )) as never;
    const r = await dispatcher(adapter(f)).calculateAsync(item());
    expect(r.status).toBe('unavailable');
  });

  it('missing input and missing key are explicit and make no HTTP call', async () => {
    const f = vi.fn();
    const d = dispatcher(adapter(f as never));
    expect(
      (await d.calculateAsync(item({ cabin_class: undefined }))).error?.code,
    ).toBe('INVALID_INPUT');
    expect(
      (await d.calculateAsync(item({ travel_date: undefined }))).error?.code,
    ).toBe('INVALID_INPUT');
    expect(
      (
        await d.calculateAsync(
          item({ legs: [{ origin: 'ZRH', destination: 'BOS' }] }),
        )
      ).error?.code,
    ).toBe('INVALID_INPUT');
    expect(
      (await dispatcher(adapter(f as never, null)).calculateAsync(item()))
        .status,
    ).toBe('unavailable');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('no silent fallback', () => {
  it('a failed TIM request is not recalculated with another methodology', async () => {
    const f = vi.fn(() => json({}, 503));
    const r = await dispatcher(adapter(f as never)).calculateAsync(item());
    expect(r.status).toBe('unavailable');
    expect(r.emissions).toBeUndefined();
    expect(r.methodology).toBeUndefined();
  });
  it('without a provider, tim is an unknown methodology (registry is not consulted as a substitute)', async () => {
    const d = new DispatcherService(
      new Registry([]),
      new AirportResolver([]),
      [],
    );
    expect((await d.calculateAsync(item())).error?.code).toBe(
      'UNKNOWN_METHODOLOGY',
    );
  });
});
