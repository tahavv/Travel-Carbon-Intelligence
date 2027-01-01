import type { RegistryRelease } from '@travel-emissions/methodology-sdk';
import { AuditTrace } from '../../../../audit/audit-trace.js';
import { ISO2_TO_ISO3 } from '../../../../reference-data/country-iso3.js';
import { rawGreatCirclePolicy } from '../../../../reference-data/distance-policy.js';
import {
  fail,
  type ActivityCalculator,
  type CalculationContext,
  type CalculationOutcome,
} from '../../../calculator.interface.js';

type Haul = 'domestic' | 'short_haul' | 'long_haul' | 'international';
const CABINS = ['economy', 'premium_economy', 'business', 'first'] as const;

type Rule = RegistryRelease['rules'][number];
const rule = (r: RegistryRelease, id: string): Rule => {
  const found = r.rules.find((x) => x.id === id);
  if (!found) throw new Error(`DEFRA release is missing rule "${id}"`);
  return found;
};

// Haul comes from the release's own tables (rules haul-by-territory, haul-assignment,
// country-code-mapping). Returns an error string when the haul cannot be determined.
export function assignHaul(
  release: RegistryRelease,
  from: string,
  to: string,
): { haul: Haul } | { error: string } {
  const table = rule(release, 'haul-by-territory').parameters.values as Record<
    string,
    Haul
  >;
  const domestic = new Set(
    rule(release, 'haul-assignment').parameters
      .domestic_territories_iso3 as string[],
  );
  const overrides = rule(release, 'country-code-mapping').parameters
    .overrides as Record<string, string>;
  const iso3 = (c: string | null): string | undefined =>
    c === null ? undefined : (overrides[c] ?? ISO2_TO_ISO3[c]);
  const a = iso3(from === '' ? null : from);
  const b = iso3(to === '' ? null : to);
  if (!a || !b) return { error: `No ISO3 country code for "${from}"/"${to}"` };
  const inA = domestic.has(a);
  const inB = domestic.has(b);
  if (inA && inB) return { haul: 'domestic' };
  if (!inA && !inB) return { haul: 'international' };
  const other = inA ? b : a;
  const h = table[other];
  if (!h || h === 'domestic')
    return { error: `Country ${other} is not in the DEFRA haul table` };
  return { haul: h };
}

export const defraCalculator: ActivityCalculator = {
  activityType: 'flight',
  methodologyId: 'defra',
  implementationKey: 'flight.defra',
  implementationVersion: '1.0.0',
  inputOptions: { cabin_class: CABINS },

  calculate({
    item,
    release,
    airports,
  }: CalculationContext): CalculationOutcome {
    const rel = release.release;
    const warnings: string[] = [];
    const assumptions: string[] = [];
    const trace = new AuditTrace();

    const cabinRaw = item.cabin_class?.trim().toLowerCase();
    let cabin: string;
    if (cabinRaw === undefined) {
      cabin = 'average';
      assumptions.push(
        'cabin_class not given: DEFRA "average passenger" factor used (source fallback)',
      );
    } else if ((CABINS as readonly string[]).includes(cabinRaw)) {
      cabin = cabinRaw;
    } else {
      return fail(
        'INVALID_INPUT',
        `cabin_class must be one of ${CABINS.join(', ')}`,
      );
    }

    let totalKg = 0;
    let totalKm = 0;
    for (const [i, leg] of item.legs.entries()) {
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

      const h = assignHaul(
        rel,
        o.airport.country ?? '',
        d.airport.country ?? '',
      );
      if ('error' in h)
        return fail(
          'UNSUPPORTED_INPUT_COMBINATION',
          `Leg ${i + 1}: ${h.error}`,
        );

      const factor = rel.factors.find(
        (f) =>
          f.conditions?.haul === h.haul && f.conditions?.cabin_class === cabin,
      );
      if (!factor)
        return fail(
          'UNSUPPORTED_INPUT_COMBINATION',
          `DEFRA ${rel.release} publishes no ${h.haul} factor for cabin "${cabin}"`,
        );

      const dist = rawGreatCirclePolicy.distance(o.airport, d.airport);
      const km = dist.raw.value;
      const kg = km * factor.value * item.passengers;
      trace.useFactor(factor);
      trace.step({
        leg: i + 1,
        haul: h.haul,
        cabin_class: cabin,
        distance_km: km,
        factor_id: factor.id,
        factor_value: factor.value,
        passengers: item.passengers,
        emissions_kg: kg,
        formula: 'distance_km x factor x passengers',
      });
      totalKg += kg;
      totalKm += km;
    }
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
