import { z } from 'zod';
import { ACTIVITY_TYPES } from './activity-type.js';
import { FlightItemSchema } from './flight-item.js';

export const CalculationItemSchema = z.discriminatedUnion('type', [
  FlightItemSchema,
]);
export type CalculationItem = z.infer<typeof CalculationItemSchema>;

export const CalculationOptionsSchema = z.strictObject({
  carbon_unit: z.enum(['g', 'kg', 't']).default('kg'),
  include_audit: z.boolean().default(false),
});

// The envelope only checks the request shape. Items stay `unknown` here so that one invalid item
// becomes an item-level failure instead of rejecting the whole request (see `parseItem`).
export const CalculationRequestEnvelopeSchema = z.strictObject({
  items: z.array(z.unknown()).min(1).max(100),
  options: CalculationOptionsSchema.optional(),
});
export type CalculationRequestEnvelope = z.infer<
  typeof CalculationRequestEnvelopeSchema
>;

export type ParsedItem =
  | { ok: true; item: CalculationItem }
  | {
      ok: false;
      error: {
        code: 'INVALID_INPUT' | 'UNKNOWN_ACTIVITY_TYPE';
        message: string;
        details?: Record<string, unknown>[];
      };
    };

export function parseItem(raw: unknown): ParsedItem {
  const type =
    typeof raw === 'object' && raw !== null
      ? (raw as { type?: unknown }).type
      : undefined;
  if (
    typeof type === 'string' &&
    !(ACTIVITY_TYPES as readonly string[]).includes(type)
  ) {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_ACTIVITY_TYPE',
        message: `Unknown activity type "${type}"`,
      },
    };
  }
  const result = CalculationItemSchema.safeParse(raw);
  if (result.success) return { ok: true, item: result.data };
  return {
    ok: false,
    error: {
      code: 'INVALID_INPUT',
      message: 'Item failed validation',
      details: result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    },
  };
}
