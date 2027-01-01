import { Inject, Injectable, Optional } from '@nestjs/common';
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
import { mapProviderError } from '../providers/error-mapper.js';
import {
  PROVIDERS,
  type ProviderAdapter,
} from '../providers/provider-adapter.js';
import { providerHealth } from '../providers/health.js';
import { providerProvenance } from '../providers/provenance.js';
import { resolveRelease } from './release-resolver.js';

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
    @Optional()
    @Inject(PROVIDERS)
    private readonly providers: ProviderAdapter[] = [],
    // Additional activity types register here; existing implementations are not edited (FR-041).
    @Optional() private readonly extra: ActivityCalculator[] = [],
  ) {}

  private failure(
    item: CalculationItem,
    code: ErrorCode,
    message: string,
    status?: ItemResult['status'],
  ): ItemResult {
    return {
      id: item.id,
      type: item.type,
      status: status ?? (UNSUPPORTED.includes(code) ? 'unsupported' : 'failed'),
      error: { code, message },
      warnings: [],
      assumptions: [],
    };
  }

  calculate(item: CalculationItem, unit: MassUnit = 'kg'): ItemResult {
    const calc = [...CALCULATORS, ...this.extra].find(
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
      loaded = resolveRelease(
        this.registry,
        item.methodology.id,
        item.methodology.version,
        item.travel_date,
      );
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
    if (item.type === 'flight' && !this.airports.loaded)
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
      assumptions: item.methodology.version
        ? out.assumptions
        : [
            `methodology version not pinned: resolved to release ${String(loaded.release.release)}`,
            ...out.assumptions,
          ],
      reference_data: [airportProvenance(this.airports), loaded.packageHash],
      audit: { ...out.audit, unit_conversions: [{ ...conv }] },
    };
  }

  // Provider methodologies (external, async) and registry methodologies (internal) share one result
  // contract. A provider failure is returned as is: no other methodology is tried.
  async calculateAsync(
    item: CalculationItem,
    unit: MassUnit = 'kg',
  ): Promise<ItemResult> {
    const provider = this.providers.find(
      (p) => p.methodologyId === item.methodology.id,
    );
    if (!provider) return this.calculate(item, unit);
    const out = await provider.calculate(item);
    if (!out.ok) {
      const m = mapProviderError(out);
      providerHealth.record(provider.providerKey, false, m.code);
      return this.failure(item, m.code, m.message, m.status);
    }
    providerHealth.record(provider.providerKey, true);
    const conv = convertMass(out.emissionsGrams, 'g', unit);
    return {
      id: item.id,
      type: item.type,
      status: 'success',
      methodology: {
        id: provider.methodologyId,
        ...providerProvenance(provider.providerKey, out.providerVersion),
      },
      emissions: { value: conv.output, unit, ...out.boundaries },
      warnings: out.warnings,
      assumptions: [`Data: ${out.attribution}`],
      audit: {
        factor_references: [],
        source_references: [
          { provider: provider.providerKey, attribution: out.attribution },
        ],
        calculation_steps: [
          { provider_response: out.raw, emissions_g: out.emissionsGrams },
        ],
        unit_conversions: [{ ...conv }],
      },
    };
  }
}
