import { z } from 'zod';
import { InputFieldSchema } from './input-fields.js';

export const ReleaseSummarySchema = z.strictObject({
  version: z.string(),
  status: z.enum(['approved', 'deprecated', 'withdrawn']),
  effective_from: z.string().nullable().optional(),
  effective_to: z.string().nullable().optional(),
  inputs: z.strictObject({
    required: z.array(z.string()),
    optional: z.array(z.string()),
  }),
  input_fields: z.array(InputFieldSchema).optional(),
  boundaries: z.strictObject({
    gas_basis: z.string(),
    lifecycle_scope: z.string(),
    non_co2_included: z.union([z.boolean(), z.literal('unknown')]),
  }),
  limitations: z.array(z.string()),
});
export type ReleaseSummary = z.infer<typeof ReleaseSummarySchema>;

export const MethodologySummarySchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  activity_type: z.string(),
  kind: z.enum(['internal', 'external_provider']),
  publisher: z.string(),
  releases: z.array(ReleaseSummarySchema),
});
export type MethodologySummary = z.infer<typeof MethodologySummarySchema>;
