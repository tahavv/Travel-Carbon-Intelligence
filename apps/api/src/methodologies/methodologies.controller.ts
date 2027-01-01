import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import {
  describeFlightInputs,
  type MethodologySummary,
  ReleaseSummary,
} from '@travel-emissions/contracts';
import { ApiError } from '../common/errors.js';
import { CALCULATORS } from './implementations/index.js';
import type { LoadedRelease, Registry } from './registry-loader.js';

export const REGISTRY = Symbol('REGISTRY');

// Draft and review releases are never exposed. Deprecated and withdrawn ones are listed for
// information but cannot be calculated (see release-guard.ts).
const VISIBLE = new Set(['approved', 'deprecated', 'withdrawn']);

const optionsOf = (id: string) => {
  const o = CALCULATORS.find((c) => c.methodologyId === id)?.inputOptions;
  return (
    o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [...v]]))
  );
};

export const toRelease = ({ release: r }: LoadedRelease): ReleaseSummary => ({
  version: String(r.release),
  status: r.status as ReleaseSummary['status'],
  effective_from: r.effective_from ?? null,
  effective_to: r.effective_to ?? null,
  inputs: r.inputs,
  input_fields: describeFlightInputs(r.inputs, optionsOf(r.methodology_id)),
  boundaries: r.boundaries,
  limitations: r.limitations,
});

@Controller('v1/methodologies')
export class MethodologiesController {
  constructor(@Inject(REGISTRY) private readonly registry: Registry) {}

  private visible(id: string): LoadedRelease[] {
    return this.registry
      .releases(id)
      .filter((l) => VISIBLE.has(l.release.status));
  }

  private summary(id: string): MethodologySummary | undefined {
    const releases = this.visible(id);
    const first = releases[0]?.release;
    if (!first || !releases.some((l) => l.release.status === 'approved'))
      return undefined;
    return {
      id,
      name: first.name ?? id,
      activity_type: first.activity_type,
      kind: 'internal',
      publisher: first.publisher,
      releases: releases.map(toRelease),
    };
  }

  @Get()
  list(@Query('activity_type') activityType?: string): {
    methodologies: MethodologySummary[];
  } {
    const all = this.registry
      .methodologyIds()
      .flatMap((id) => this.summary(id) ?? []);
    return {
      methodologies: activityType
        ? all.filter((m) => m.activity_type === activityType)
        : all,
    };
  }

  @Get(':id')
  detail(@Param('id') id: string): MethodologySummary {
    const found = this.summary(id);
    if (!found)
      throw new ApiError(404, 'NOT_FOUND', `Methodology "${id}" not found`);
    return found;
  }

  @Get(':id/releases')
  releases(@Param('id') id: string): { releases: ReleaseSummary[] } {
    return { releases: this.detail(id).releases };
  }

  @Get(':id/releases/:version')
  release(
    @Param('id') id: string,
    @Param('version') version: string,
  ): ReleaseSummary {
    const found = this.detail(id).releases.find((r) => r.version === version);
    if (!found)
      throw new ApiError(
        404,
        'NOT_FOUND',
        `Release "${version}" of "${id}" not found`,
      );
    return found;
  }
}
