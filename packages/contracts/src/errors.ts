import { z } from 'zod';

export const ERROR_CODES = [
  'INVALID_INPUT',
  'UNKNOWN_ACTIVITY_TYPE',
  'UNKNOWN_METHODOLOGY',
  'METHODOLOGY_VERSION_NOT_FOUND',
  'METHODOLOGY_NOT_APPROVED',
  'UNSUPPORTED_INPUT_COMBINATION',
  'REFERENCE_DATA_NOT_FOUND',
  'PROVIDER_UNAVAILABLE',
  'CALCULATION_FAILED',
  'INCOMPATIBLE_AGGREGATION',
  'UNAUTHORIZED',
  'RATE_LIMITED',
  'NOT_FOUND',
  'STATE_CONFLICT',
  'INTERNAL_ERROR',
  // Temporary: returned by POST /v1/calculations until task T060 wires the calculation service.
  'NOT_IMPLEMENTED',
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  details: z.array(z.record(z.string(), z.unknown())).optional(),
});
export type ApiErrorBody = z.infer<typeof ErrorSchema>;
