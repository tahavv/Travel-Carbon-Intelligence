import { z } from 'zod';
import { ErrorCodeSchema } from './errors.js';

export const CarbonUnitSchema = z.enum(['g', 'kg', 't']);

export const EmissionsSchema = z.strictObject({
  value: z.number(),
  unit: CarbonUnitSchema,
  gas_basis: z.enum(['CO2', 'CO2e', 'unknown']),
  lifecycle_scope: z.enum(['TTW', 'WTW', 'other', 'unknown']),
  non_co2_included: z.union([z.boolean(), z.literal('unknown')]),
});

export const AuditSchema = z.strictObject({
  factor_references: z.array(z.record(z.string(), z.unknown())),
  source_references: z.array(z.record(z.string(), z.unknown())),
  calculation_steps: z.array(z.record(z.string(), z.unknown())),
  unit_conversions: z.array(z.record(z.string(), z.unknown())).optional(),
  raw_distance: z.record(z.string(), z.unknown()).optional(),
  adjusted_distance: z.record(z.string(), z.unknown()).optional(),
});

// `emissions` is present only when status is "success": a non-success item never carries a number.
export const ItemResultSchema = z
  .strictObject({
    id: z.string(),
    calculation_id: z.string().optional(),
    type: z.string(),
    status: z.enum(['success', 'unsupported', 'unavailable', 'failed']),
    error: z
      .strictObject({ code: ErrorCodeSchema, message: z.string() })
      .optional(),
    methodology: z
      .strictObject({
        id: z.string(),
        version: z.string().optional(),
        implementation_version: z.string().optional(),
        provider: z.string().optional(),
        provider_version: z.string().optional(),
      })
      .optional(),
    emissions: EmissionsSchema.optional(),
    distance: z
      .strictObject({ value: z.number(), unit: z.literal('km') })
      .optional(),
    warnings: z.array(z.string()),
    assumptions: z.array(z.string()),
    reference_data: z.array(z.string()).optional(),
    audit: AuditSchema.optional(),
  })
  .refine((r) => r.status === 'success' || r.emissions === undefined, {
    message: 'emissions must be absent unless status is success',
    path: ['emissions'],
  });
export type ItemResult = z.infer<typeof ItemResultSchema>;

export const TotalSchema = z.strictObject({
  aggregation_status: z.enum([
    'compatible',
    'partial',
    'incompatible',
    'none_summable',
  ]),
  value: z.number().optional(),
  unit: CarbonUnitSchema.optional(),
  gas_basis: z.string().optional(),
  lifecycle_scope: z.string().optional(),
  included_item_ids: z.array(z.string()).optional(),
  excluded_items: z
    .array(z.strictObject({ id: z.string(), reason: z.string() }))
    .optional(),
});

export const CalculationResponseSchema = z.strictObject({
  calculation_id: z.string(),
  status: z.enum(['success', 'partial', 'failed']),
  total: TotalSchema,
  items: z.array(ItemResultSchema),
});
export type CalculationResponse = z.infer<typeof CalculationResponseSchema>;
