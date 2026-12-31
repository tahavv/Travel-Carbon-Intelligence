import { z } from 'zod';

export const AirportStatusSchema = z.enum(['active', 'closed', 'unknown']);

// IATA: 3 characters, ICAO: 4. At least one must be present; coordinates are bounded.
export const AirportSchema = z
  .strictObject({
    iata: z
      .string()
      .regex(/^[A-Z0-9]{3}$/)
      .nullable(),
    icao: z
      .string()
      .regex(/^[A-Z0-9]{4}$/)
      .nullable(),
    name: z.string().min(1),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    country: z.string().nullable(),
    region: z.string().nullable(),
    status: AirportStatusSchema,
  })
  .refine((a) => a.iata !== null || a.icao !== null, {
    message: 'iata or icao is required',
    path: ['iata'],
  });
export type Airport = z.infer<typeof AirportSchema>;
