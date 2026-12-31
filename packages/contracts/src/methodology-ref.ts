import { z } from 'zod';

export const MethodologyIdSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9-]{0,63}$/,
    'lowercase letters, digits and hyphens, starting with a letter',
  );

export const MethodologyVersionSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/,
    'letters, digits, dot, underscore or hyphen',
  );

// `version` is an optional pin. Omitted: the latest approved release effective for the travel date.
export const MethodologyRefSchema = z.strictObject({
  id: MethodologyIdSchema,
  version: MethodologyVersionSchema.optional(),
});
export type MethodologyRef = z.infer<typeof MethodologyRefSchema>;
