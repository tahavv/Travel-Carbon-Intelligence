import { z } from 'zod';
import { MethodologyRefSchema } from './methodology-ref.js';

// IATA (3) or ICAO (4) letters; resolution and normalisation happen in the airport resolver.
const AirportCodeSchema = z
  .string()
  .regex(/^(?:[A-Za-z]{3}|[A-Za-z]{4})$/, 'IATA or ICAO code');

export const FlightLegSchema = z.strictObject({
  origin: AirportCodeSchema,
  destination: AirportCodeSchema,
  // Aircraft details, needed only by methodologies whose factors depend on them (ADEME).
  seat_band: z.enum(['20-50', '51-100', '101-220', 'over-220']).optional(),
  propulsion: z.enum(['jet', 'turboprop']).optional(),
  // Needed by provider methodologies that price a scheduled flight (TIM).
  operating_carrier: z
    .string()
    .regex(/^[A-Z0-9]{2}$/, 'IATA carrier code')
    .optional(),
  flight_number: z.number().int().min(1).max(9999).optional(),
});

// `legs` is an array so multi-leg needs no breaking change. Whether more than one leg is
// supported is decided per methodology (UNSUPPORTED_INPUT_COMBINATION), not by this schema.
// Fields beyond these are added only when the first selected methodology justifies them.
export const FlightItemSchema = z.strictObject({
  id: z.string().min(1).max(64),
  type: z.literal('flight'),
  methodology: MethodologyRefSchema,
  travel_date: z.iso.date().optional(),
  legs: z.array(FlightLegSchema).min(1).max(20),
  passengers: z.number().int().positive(),
  cabin_class: z.string().min(1).max(32).optional(),
  method_options: z.record(z.string(), z.unknown()).optional(),
});
export type FlightItem = z.infer<typeof FlightItemSchema>;
