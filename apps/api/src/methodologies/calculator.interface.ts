import type {
  ErrorCode,
  FlightItem,
  ItemResult,
} from '@travel-emissions/contracts';
import type { AirportResolver } from '../reference-data/airport-resolver.js';
import type { LoadedRelease } from './registry-loader.js';

export interface CalculationContext {
  item: FlightItem;
  release: LoadedRelease;
  airports: AirportResolver;
}

export type CalculationOutcome =
  | {
      ok: true;
      emissionsKg: number;
      distanceKm: number;
      warnings: string[];
      assumptions: string[];
      audit: NonNullable<ItemResult['audit']>;
    }
  | { ok: false; code: ErrorCode; message: string };

// One reviewed implementation per methodology. Each owns its formula; there is no generic
// formula interpreter and no cross-methodology fallback.
export interface ActivityCalculator {
  readonly activityType: string;
  readonly methodologyId: string;
  // Must equal the release's `implementation.key`.
  readonly implementationKey: string;
  readonly implementationVersion: string;
  // Allowed values of inputs this implementation narrows (shown in forms). Others come from contracts.
  readonly inputOptions?: Record<string, readonly string[]>;
  calculate(ctx: CalculationContext): CalculationOutcome;
}

export const fail = (
  code: ErrorCode,
  message: string,
): { ok: false; code: ErrorCode; message: string } => ({
  ok: false,
  code,
  message,
});
