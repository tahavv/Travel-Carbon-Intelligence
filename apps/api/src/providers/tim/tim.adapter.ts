import type { FlightItem } from '@travel-emissions/contracts';
import { z } from 'zod';
import {
  type ProviderAdapter,
  type ProviderOutcome,
} from '../provider-adapter.js';
import {
  DEFAULT_RETRY,
  TransientError,
  withRetry,
  type RetryPolicy,
} from '../retry-policy.js';

const Grams = z.number();
const ResponseSchema = z.object({
  modelVersion: z.object({
    major: z.number(),
    minor: z.number(),
    patch: z.number(),
    dated: z.string().optional(),
  }),
  flightEmissions: z.array(
    z.object({
      errors: z
        .array(
          z.object({
            code: z.number().optional(),
            message: z.string().optional(),
          }),
        )
        .optional(),
      contrailsImpactBucket: z.string().optional(),
      emissionsGramsPerPax: z
        .object({
          first: Grams.optional(),
          business: Grams.optional(),
          premiumEconomy: Grams.optional(),
          economy: Grams.optional(),
        })
        .optional(),
    }),
  ),
});

const CABIN = {
  economy: 'economy',
  premium_economy: 'premiumEconomy',
  business: 'business',
  first: 'first',
} as const;

export const TIM_ATTRIBUTION = 'Google Travel Impact Model (CC BY-SA 4.0)';

export class TimAdapter implements ProviderAdapter {
  readonly methodologyId = 'tim';
  readonly providerKey = 'google-tim';
  readonly name = 'Google Travel Impact Model';
  readonly publisher = 'Google';
  readonly inputs = {
    required: [
      'origin',
      'destination',
      'operating_carrier',
      'flight_number',
      'passengers',
      'cabin_class',
      'travel_date',
    ],
    optional: [],
  };
  readonly inputOptions = { cabin_class: Object.keys(CABIN) };

  constructor(
    private readonly apiKey: string | undefined = process.env.TIM_API_KEY,
    private readonly baseUrl = process.env.TIM_API_BASE ??
      'https://travelimpactmodel.googleapis.com',
    private readonly fetchFn: typeof fetch = fetch,
    private readonly retry: RetryPolicy = DEFAULT_RETRY,
    private readonly sleep?: (ms: number) => Promise<void>,
  ) {}

  async calculate(item: FlightItem): Promise<ProviderOutcome> {
    const cabin = CABIN[item.cabin_class?.toLowerCase() as keyof typeof CABIN];
    if (!cabin)
      return {
        ok: false,
        kind: 'invalid',
        message:
          'TIM needs cabin_class: economy, premium_economy, business or first',
      };
    if (!item.travel_date)
      return {
        ok: false,
        kind: 'invalid',
        message:
          'TIM needs travel_date (a present or future date within 11 months)',
      };
    const [year, month, day] = item.travel_date.split('-').map(Number);
    const flights: Record<string, unknown>[] = [];
    for (const [i, l] of item.legs.entries()) {
      if (!l.operating_carrier || !l.flight_number)
        return {
          ok: false,
          kind: 'invalid',
          message: `Leg ${i + 1}: TIM needs operating_carrier and flight_number`,
        };
      flights.push({
        origin: l.origin.toUpperCase(),
        destination: l.destination.toUpperCase(),
        operatingCarrierCode: l.operating_carrier,
        flightNumber: l.flight_number,
        departureDate: { year, month, day },
      });
    }
    if (!this.apiKey)
      return {
        ok: false,
        kind: 'unavailable',
        message: 'TIM is not configured (TIM_API_KEY missing)',
      };

    let body: unknown;
    try {
      body = await withRetry(
        async (signal) => {
          let res: Response;
          try {
            res = await this.fetchFn(
              `${this.baseUrl}/v1/flights:computeFlightEmissions?key=${encodeURIComponent(this.apiKey!)}`,
              {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ flights }),
                signal,
              },
            );
          } catch (e) {
            if (e instanceof Error && e.name === 'AbortError') throw e;
            throw new TransientError('Network error calling TIM');
          }
          if (res.status >= 500 || res.status === 429)
            throw new TransientError(`TIM responded ${res.status}`);
          if (!res.ok) throw new HttpRejected(res.status);
          return res.json();
        },
        this.retry,
        this.sleep,
      );
    } catch (e) {
      if (e instanceof HttpRejected)
        return {
          ok: false,
          kind: e.status === 400 ? 'invalid' : 'unavailable',
          message: `TIM rejected the request (HTTP ${e.status})`,
        };
      return {
        ok: false,
        kind: 'unavailable',
        message: 'TIM is unavailable or timed out',
      };
    }

    const parsed = ResponseSchema.safeParse(body);
    if (
      !parsed.success ||
      parsed.data.flightEmissions.length !== flights.length
    )
      return {
        ok: false,
        kind: 'unavailable',
        message: 'TIM returned an unexpected response',
      };
    let grams = 0;
    const warnings: string[] = [];
    for (const [i, fe] of parsed.data.flightEmissions.entries()) {
      const err = fe.errors?.[0];
      if (err?.code === 3)
        return {
          ok: false,
          kind: 'invalid',
          message: `Leg ${i + 1}: ${err.message ?? 'TIM rejected the input'}`,
        };
      const g = fe.emissionsGramsPerPax?.[cabin];
      if (g === undefined)
        return {
          ok: false,
          kind: 'unsupported',
          message: `Leg ${i + 1}: TIM has no estimate for this flight`,
        };
      grams += g * item.passengers;
      if (fe.contrailsImpactBucket)
        warnings.push(
          `Leg ${i + 1} contrails impact: ${fe.contrailsImpactBucket}`,
        );
    }
    const v = parsed.data.modelVersion;
    return {
      ok: true,
      emissionsGrams: grams,
      providerVersion: `${v.major}.${v.minor}.${v.patch}${v.dated ? ` (${v.dated})` : ''}`,
      boundaries: {
        gas_basis: 'CO2e',
        lifecycle_scope: 'WTW',
        non_co2_included: true,
      },
      attribution: TIM_ATTRIBUTION,
      warnings,
      raw: { model_version: v, legs: flights.length },
    };
  }
}

class HttpRejected extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}
