import { AuditTrace } from '../../../../audit/audit-trace.js';
import { rawGreatCirclePolicy } from '../../../../reference-data/distance-policy.js';
import {
  fail,
  type ActivityCalculator,
  type CalculationContext,
  type CalculationOutcome,
} from '../../../calculator.interface.js';

export const ademeCalculator: ActivityCalculator = {
  activityType: 'flight',
  methodologyId: 'ademe',
  implementationKey: 'flight.ademe',
  implementationVersion: '1.0.0',

  calculate({
    item,
    release,
    airports,
  }: CalculationContext): CalculationOutcome {
    const rel = release.release;
    const warnings: string[] = [];
    const assumptions: string[] = [];
    const trace = new AuditTrace();
    if (item.cabin_class !== undefined)
      warnings.push(
        'ADEME factors have no cabin class dimension: cabin_class was not used',
      );

    let totalKg = 0;
    let totalKm = 0;
    for (const [i, leg] of item.legs.entries()) {
      if (!leg.seat_band)
        return fail(
          'INVALID_INPUT',
          `Leg ${i + 1}: seat_band is required by ADEME (20-50, 51-100, 101-220, over-220)`,
        );
      const o = airports.resolve(leg.origin);
      const d = airports.resolve(leg.destination);
      for (const [name, r] of [
        ['origin', o],
        ['destination', d],
      ] as const)
        if (!r.ok)
          return fail(
            'REFERENCE_DATA_NOT_FOUND',
            `Leg ${i + 1} ${name}: airport code ${r.error}`,
          );
      if (!o.ok || !d.ok) throw new Error('unreachable');
      for (const a of [o.airport, d.airport])
        if (a.status === 'closed')
          warnings.push(
            `Airport ${a.iata ?? a.icao} is closed in reference data`,
          );

      const dist = rawGreatCirclePolicy.distance(o.airport, d.airport);
      const km = dist.raw.value;
      // Band edges are half-open [min, max) (rule band-boundary).
      const candidates = rel.factors.filter((f) => {
        const c = f.conditions as {
          seat_band: string;
          distance_km_min: number;
          distance_km_max: number | null;
        };
        return (
          c.seat_band === leg.seat_band &&
          km >= c.distance_km_min &&
          (c.distance_km_max === null || km < c.distance_km_max)
        );
      });
      if (candidates.length === 0)
        return fail(
          'UNSUPPORTED_INPUT_COMBINATION',
          `Leg ${i + 1}: ADEME ${rel.release} has no factor for seat_band ${leg.seat_band} at ${km.toFixed(1)} km`,
        );
      let factor = candidates[0];
      if (candidates.length > 1) {
        const byProp = leg.propulsion
          ? candidates.filter(
              (f) => f.conditions?.propulsion === leg.propulsion,
            )
          : [];
        if (byProp.length !== 1)
          return fail(
            leg.propulsion ? 'UNSUPPORTED_INPUT_COMBINATION' : 'INVALID_INPUT',
            `Leg ${i + 1}: propulsion (jet or turboprop) is required and must match a published factor for seat_band ${leg.seat_band} below 500 km`,
          );
        factor = byProp[0];
      } else if (
        leg.propulsion &&
        factor.conditions?.propulsion &&
        factor.conditions.propulsion !== leg.propulsion
      )
        return fail(
          'UNSUPPORTED_INPUT_COMBINATION',
          `Leg ${i + 1}: ADEME publishes only ${String(factor.conditions.propulsion)} for seat_band ${leg.seat_band} at this distance`,
        );

      const kg = km * factor.value * item.passengers;
      trace.useFactor(factor);
      trace.step({
        leg: i + 1,
        seat_band: leg.seat_band,
        distance_km: km,
        factor_id: factor.id,
        factor_value: factor.value,
        passengers: item.passengers,
        emissions_kg: kg,
        formula: 'distance_km x factor x passengers',
        band_rule: '[min, max)',
      });
      totalKg += kg;
      totalKm += km;
    }
    assumptions.push(
      'ADEME factors are labelled "France continentale" and applied to this route as published',
    );
    trace.raw = {
      value: totalKm,
      unit: 'km',
      basis: 'sum of leg great-circle distances',
    };
    return {
      ok: true,
      emissionsKg: totalKg,
      distanceKm: totalKm,
      warnings,
      assumptions,
      audit: trace.build(),
    };
  },
};
