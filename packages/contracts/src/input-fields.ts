import { z } from 'zod';
import { FlightItemSchema, FlightLegSchema } from './flight-item.js';

// Describes one input a methodology release accepts, so clients can build forms from data.
export const InputFieldSchema = z.strictObject({
  name: z.string(),
  scope: z.enum(['item', 'leg']),
  type: z.enum(['airport', 'integer', 'string', 'enum', 'date']),
  label: z.string(),
  required: z.boolean(),
  options: z.array(z.string()).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});
export type InputField = z.infer<typeof InputFieldSchema>;

type Base = Omit<InputField, 'required'>;

// Every flight input the contract accepts. A release/provider lists the names it uses
// (`inputs.required/optional`); names outside this catalog are not sendable and are not shown.
const FLIGHT_FIELDS: Record<string, Base> = {
  origin: { name: 'origin', scope: 'leg', type: 'airport', label: 'Origin' },
  destination: {
    name: 'destination',
    scope: 'leg',
    type: 'airport',
    label: 'Destination',
  },
  seat_band: {
    name: 'seat_band',
    scope: 'leg',
    type: 'enum',
    label: 'Seat band',
    options: [...FlightLegSchema.shape.seat_band.unwrap().options],
  },
  propulsion: {
    name: 'propulsion',
    scope: 'leg',
    type: 'enum',
    label: 'Propulsion',
    options: [...FlightLegSchema.shape.propulsion.unwrap().options],
  },
  operating_carrier: {
    name: 'operating_carrier',
    scope: 'leg',
    type: 'string',
    label: 'Operating carrier (IATA, e.g. AF)',
  },
  flight_number: {
    name: 'flight_number',
    scope: 'leg',
    type: 'integer',
    label: 'Flight number',
    min: 1,
    max: 9999,
  },
  passengers: {
    name: 'passengers',
    scope: 'item',
    type: 'integer',
    label: 'Passengers',
    min: 1,
  },
  cabin_class: {
    name: 'cabin_class',
    scope: 'item',
    type: 'string',
    label: 'Cabin class',
  },
  travel_date: {
    name: 'travel_date',
    scope: 'item',
    type: 'date',
    label: 'Travel date',
  },
};

export const FLIGHT_FIELD_NAMES = Object.keys(FLIGHT_FIELDS);
// Guard against the catalog drifting from the request contract.
export const FLIGHT_SCOPES = {
  item: Object.keys(FlightItemSchema.shape),
  leg: Object.keys(FlightLegSchema.shape),
};

// Builds the form descriptors of a flight release/provider. `options` lets a methodology narrow
// or supply the allowed values of a field (e.g. DEFRA cabin classes). `travel_date` is always
// offered: it selects the effective release, so it is optional unless the methodology requires it.
export function describeFlightInputs(
  inputs: { required: string[]; optional: string[] },
  options: Record<string, string[]> = {},
): InputField[] {
  const names = [...inputs.required, ...inputs.optional];
  if (!names.includes('travel_date')) names.push('travel_date');
  return names.flatMap((n) => {
    const base = FLIGHT_FIELDS[n];
    if (!base) return [];
    const opts = options[n] ?? base.options;
    return [
      {
        ...base,
        required: inputs.required.includes(n),
        ...(opts ? { type: 'enum' as const, options: opts } : {}),
      },
    ];
  });
}
