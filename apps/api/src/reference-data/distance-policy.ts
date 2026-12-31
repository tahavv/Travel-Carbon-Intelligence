import { greatCircleKm, type Coordinates } from './distance.js';

export interface DistanceResult {
  raw: { value: number; unit: 'km'; basis: string };
  // Present only when the methodology specifies an adjustment; both values go to audit.
  adjusted?: { value: number; unit: 'km'; basis: string };
}

// A methodology chooses its distance treatment. Great-circle distance is not assumed to be
// sufficient: any uplift or routing adjustment must come from the methodology's own source.
export interface DistancePolicy {
  key: string;
  distance(from: Coordinates, to: Coordinates): DistanceResult;
}

export const rawGreatCirclePolicy: DistancePolicy = {
  key: 'great-circle-raw',
  distance: (from, to) => ({
    raw: {
      value: greatCircleKm(from, to),
      unit: 'km',
      basis: 'great-circle, mean Earth radius',
    },
  }),
};
