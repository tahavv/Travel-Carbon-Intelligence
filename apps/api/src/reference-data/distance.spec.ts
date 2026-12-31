import { describe, expect, it } from 'vitest';
import { EARTH_RADIUS_KM, greatCircleKm } from './distance.js';
import { rawGreatCirclePolicy } from './distance-policy.js';

const p = (latitude: number, longitude: number) => ({ latitude, longitude });
const R = EARTH_RADIUS_KM;

// Exact geometric identities, so no emissions or distance reference data is assumed.
describe('greatCircleKm', () => {
  it('is zero for identical points', () => {
    expect(greatCircleKm(p(48.85, 2.35), p(48.85, 2.35))).toBe(0);
  });
  it('matches exact arc lengths', () => {
    expect(greatCircleKm(p(0, 0), p(0, 1))).toBeCloseTo(
      (2 * Math.PI * R) / 360,
      9,
    );
    expect(greatCircleKm(p(0, 0), p(90, 0))).toBeCloseTo((Math.PI * R) / 2, 9);
    expect(greatCircleKm(p(0, 0), p(0, 180))).toBeCloseTo(Math.PI * R, 9);
    expect(greatCircleKm(p(90, 0), p(-90, 0))).toBeCloseTo(Math.PI * R, 9);
  });
  it('takes the short way across the antimeridian', () => {
    expect(greatCircleKm(p(0, 179), p(0, -179))).toBeCloseTo(
      (2 * 2 * Math.PI * R) / 360,
      9,
    );
  });
  it('is symmetric and scales linearly with the radius', () => {
    const a = p(36.85, 10.23);
    const b = p(49.01, 2.55);
    expect(greatCircleKm(a, b)).toBe(greatCircleKm(b, a));
    expect(greatCircleKm(a, b, 2 * R)).toBeCloseTo(2 * greatCircleKm(a, b), 9);
  });
  it('agrees with the spherical law of cosines on deterministic pseudo-random pairs', () => {
    let seed = 12345;
    const rnd = () =>
      (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let i = 0; i < 200; i++) {
      const a = p(rnd() * 180 - 90, rnd() * 360 - 180);
      const b = p(rnd() * 180 - 90, rnd() * 360 - 180);
      const rad = (d: number) => (d * Math.PI) / 180;
      const cosine =
        R *
        Math.acos(
          Math.min(
            1,
            Math.max(
              -1,
              Math.sin(rad(a.latitude)) * Math.sin(rad(b.latitude)) +
                Math.cos(rad(a.latitude)) *
                  Math.cos(rad(b.latitude)) *
                  Math.cos(rad(b.longitude - a.longitude)),
            ),
          ),
        );
      const d = greatCircleKm(a, b);
      if (d > 100 && d < 19000)
        expect(Math.abs(d - cosine) / d).toBeLessThan(1e-6);
    }
  });
  it.each([
    ['latitude too large', p(91, 0), p(0, 0)],
    ['longitude too large', p(0, 0), p(0, 181)],
    ['NaN', p(NaN, 0), p(0, 0)],
  ])('rejects out-of-range coordinates (%s)', (_n, a, b) => {
    expect(() => greatCircleKm(a, b)).toThrow(RangeError);
  });
});

describe('rawGreatCirclePolicy', () => {
  it('returns the raw distance only, with no adjustment', () => {
    const r = rawGreatCirclePolicy.distance(p(0, 0), p(0, 1));
    expect(r.raw.unit).toBe('km');
    expect(r.adjusted).toBeUndefined();
  });
});
