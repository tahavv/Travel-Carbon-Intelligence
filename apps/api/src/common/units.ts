export type MassUnit = 'g' | 'kg' | 't';

const GRAMS: Record<MassUnit, number> = { g: 1, kg: 1_000, t: 1_000_000 };

export interface UnitConversion {
  from: MassUnit;
  to: MassUnit;
  factor: number;
  input: number;
  output: number;
}

// Only the mass units the API contract allows. The trace records factor and both values.
export function convertMass(
  value: number,
  from: MassUnit,
  to: MassUnit,
): UnitConversion {
  const factor = GRAMS[from] / GRAMS[to];
  return { from, to, factor, input: value, output: value * factor };
}
