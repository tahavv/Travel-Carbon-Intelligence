// Mean Earth radius (IUGG), km. This is the shared utility's default only: a methodology that
// specifies another radius or distance treatment supplies its own policy (distance-policy.ts).
export const EARTH_RADIUS_KM = 6371.0088;

export interface Coordinates {
  latitude: number;
  longitude: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

export function greatCircleKm(
  a: Coordinates,
  b: Coordinates,
  radiusKm = EARTH_RADIUS_KM,
): number {
  for (const p of [a, b]) {
    if (!(Math.abs(p.latitude) <= 90) || !(Math.abs(p.longitude) <= 180))
      throw new RangeError(
        `Coordinates out of range: ${p.latitude}, ${p.longitude}`,
      );
  }
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) *
      Math.cos(rad(b.latitude)) *
      Math.sin(dLon / 2) ** 2;
  return 2 * radiusKm * Math.asin(Math.min(1, Math.sqrt(h)));
}
