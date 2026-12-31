import { Inject, Injectable } from '@nestjs/common';
import type {
  CalculationItem,
  ErrorCode,
  ItemResult,
} from '@travel-emissions/contracts';
import { ApiError } from '../common/errors.js';
import { convertMass, type MassUnit } from '../common/units.js';
import type { AirportResolver } from '../reference-data/airport-resolver.js';
import { AIRPORTS } from '../reference-data/airports.controller.js';
import { airportProvenance } from '../reference-data/provenance.js';
import type { ActivityCalculator } from './calculator.interface.js';
import { ademeCalculator } from './implementations/flight/ademe/calculator.js';
import { defraCalculator } from './implementations/flight/defra/calculator.js';
import { REGISTRY } from './methodologies.controller.js';
import type { LoadedRelease, Registry } from './registry-loader.js';
import { selectCalculableRelease } from './release-guard.js';

const CALCULATORS: ActivityCalculator[] = [defraCalculator, ademeCalculator];

const UNSUPPORTED: ErrorCode[] = [
  'UNKNOWN_METHODOLOGY',
  'METHODOLOGY_VERSION_NOT_FOUND',
  'METHODOLOGY_NOT_APPROVED',
  'UNSUPPORTED_INPUT_COMBINATION',
];

// Routes one item by (activity type, methodology id, release) to its reviewed calculator.
// It never falls back to another methodology or release.
@Injectable()
export class DispatcherService {
  constructor(
    @Inject(REGISTRY) private readonly registry: Registry,
    @Inject(AIRPORTS) private readonly airports: AirportResolver,
  ) {}

  private failure(
    item: CalculationItem,
    code: ErrorCode,
    message: string,
  ): ItemResult {
    return {
      id: item.id,
      type: item.type,
      status: UNSUPPORTED.includes(code) ? 'unsupported' : 'failed',
      error: { code, message },
      warnings: [],
      assumptions: [],
    };
  }

  // No pin: the newest approved release (by publication date, then release label).
  private pick(id: string, version?: string): LoadedRelease {
    if (version) return selectCalculableRelease(this.registry, id, version);
    if (!this.registry.hasMethodology(id))
      throw new ApiError(
        400,
        'UNKNOWN_METHODOLOGY',
        `Unknown methodology "${id}"`,
      );
    const approved = this.registry
      .releases(id)
      .filter((r) => r.release.status === 'approved')
      .sort(
        (a, b) =>
          (b.release.publication_date ?? '').localeCompare(
            a.release.publication_date ?? '',
          ) ||
          String(b.release.release).localeCompare(String(a.release.release)),
      );
    if (!approved.length)
      throw new ApiError(
        400,
        'METHODOLOGY_NOT_APPROVED',
        `No approved release for "${id}"`,
      );
    return approved[0];
  }

  calculate(item: CalculationItem, unit: MassUnit = 'kg'): ItemResult {
    const calc = CALCULATORS.find(
      (c) =>
        c.activityType === item.type && c.methodologyId === item.methodology.id,
    );
    if (!calc)
      return this.failure(
        item,
        'UNKNOWN_METHODOLOGY',
        `No ${item.type} calculator for methodology "${item.methodology.id}"`,
      );
    let loaded: LoadedRelease;
    try {
      loaded = this.pick(item.methodology.id, item.methodology.version);
    } catch (e) {
      if (e instanceof ApiError) return this.failure(item, e.code, e.message);
      throw e;
    }
    if (loaded.release.implementation.key !== calc.implementationKey)
      return this.failure(
        item,
        'CALCULATION_FAILED',
        `Release implementation "${loaded.release.implementation.key}" does not match calculator "${calc.implementationKey}"`,
      );
    if (!this.airports.loaded)
      return this.failure(
        item,
        'REFERENCE_DATA_NOT_FOUND',
        'Airport reference data is not loaded',
      );

    const out = calc.calculate({
      item,
      release: loaded,
      airports: this.airports,
    });
    if (!out.ok) return this.failure(item, out.code, out.message);

    const conv = convertMass(out.emissionsKg, 'kg', unit);
    const b = loaded.release.boundaries;
    return {
      id: item.id,
      type: item.type,
      status: 'success',
      methodology: {
        id: loaded.release.methodology_id,
        version: String(loaded.release.release),
        implementation_version: calc.implementationVersion,
      },
      emissions: {
        value: conv.output,
        unit,
        gas_basis: b.gas_basis,
        lifecycle_scope: b.lifecycle_scope,
        non_co2_included: b.non_co2_included,
      },
      distance: { value: out.distanceKm, unit: 'km' },
      warnings: out.warnings,
      assumptions: out.assumptions,
      reference_data: [airportProvenance(this.airports), loaded.packageHash],
      audit: { ...out.audit, unit_conversions: [{ ...conv }] },
    };
  }
}
