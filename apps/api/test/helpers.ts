import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { FlightItem } from '@travel-emissions/contracts';
import { DispatcherService } from '../src/methodologies/dispatcher.service.js';
import {
  defaultRegistryPath,
  loadRegistry,
} from '../src/methodologies/registry-loader.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';

export interface GoldenCase {
  name: string;
  item: Pick<FlightItem, 'legs' | 'passengers' | 'cabin_class'>;
  factor_id: string;
  distance_km: number;
  expected_kg: number;
}
export interface Golden {
  derived: boolean;
  note: string;
  methodology: string;
  release: string;
  source_ref: { source_id: string };
  airports: ConstructorParameters<typeof AirportResolver>[0];
  cases: GoldenCase[];
}

export const golden = (name: string): Golden =>
  JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          `../../../packages/test-fixtures/golden/${name}.json`,
          import.meta.url,
        ),
      ),
      'utf8',
    ),
  );

export const registry = loadRegistry(defaultRegistryPath());

export function dispatcherFor(g: Golden): DispatcherService {
  return new DispatcherService(
    registry,
    new AirportResolver(g.airports, {
      id: 'fixture',
      release: 'fixture',
      checksum: 'fixture',
    }),
  );
}

export const flight = (
  id: string,
  methodology: { id: string; version?: string },
  rest: Partial<FlightItem> & Pick<FlightItem, 'legs'>,
): FlightItem => ({
  id,
  type: 'flight',
  methodology,
  passengers: 1,
  ...rest,
});
