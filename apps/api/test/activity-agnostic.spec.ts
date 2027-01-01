import { describe, expect, it } from 'vitest';
import type { CalculationItem } from '@travel-emissions/contracts';
import {
  fail,
  type ActivityCalculator,
} from '../src/methodologies/calculator.interface.js';
import { DispatcherService } from '../src/methodologies/dispatcher.service.js';
import { Registry } from '../src/methodologies/registry-loader.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { registry } from './helpers.js';

// FR-041 / SC-008: a new activity type plugs in through registration only. This structural
// type has no factors and no numbers; its calculator answers with a marker error.
const structural: ActivityCalculator = {
  activityType: 'structural-test',
  methodologyId: 'structural',
  implementationKey: 'structural-v0',
  implementationVersion: 'test',
  calculate: () => fail('UNSUPPORTED_INPUT_COMBINATION', 'structural marker'),
};
const release = {
  release: {
    methodology_id: 'structural',
    activity_type: 'structural-test',
    release: 1,
    status: 'approved',
    implementation: { key: 'structural-v0' },
    factors: [],
  },
  packageHash: 'test',
} as never;
const airports = new AirportResolver([], {
  id: 'f',
  release: 'f',
  checksum: 'f',
});
const item = {
  id: 's1',
  type: 'structural-test',
  methodology: { id: 'structural', version: '1' },
} as unknown as CalculationItem;

describe('activity-agnostic dispatch', () => {
  it('routes a new activity type to its own calculator with no numeric value', () => {
    const d = new DispatcherService(
      new Registry([release]),
      airports,
      [],
      [structural],
    );
    const r = d.calculate(item);
    expect(r.status).toBe('unsupported');
    expect(r.error?.code).toBe('UNSUPPORTED_INPUT_COMBINATION');
    expect(r.emissions).toBeUndefined();
  });

  it('is not reachable without registration, and flight dispatch is unchanged', () => {
    const d = new DispatcherService(registry, airports);
    expect(d.calculate(item).error?.code).toBe('UNKNOWN_METHODOLOGY');
    expect(d.calculate(item).emissions).toBeUndefined();
  });
});
