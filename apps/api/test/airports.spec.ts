import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { REGISTRY } from '../src/methodologies/methodologies.controller.js';
import { Registry } from '../src/methodologies/registry-loader.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import {
  insertAirportRelease,
  loadLatestAirports,
} from '../src/reference-data/airport-store.js';
import { AIRPORTS } from '../src/reference-data/airports.controller.js';

const airports = [
  {
    iata: 'AAA',
    icao: 'AAAA',
    name: 'Alpha International',
    latitude: 1,
    longitude: 2,
    country: 'XX',
    region: null,
    status: 'active' as const,
  },
  {
    iata: 'BBB',
    icao: null,
    name: 'Beta Field',
    latitude: 3,
    longitude: 4,
    country: 'XX',
    region: null,
    status: 'closed' as const,
  },
];

describe('GET /v1/airports/search', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AIRPORTS)
      .useValue(
        new AirportResolver(airports, {
          id: 'r',
          release: '2026-12-31',
          checksum: 'c',
        }),
      )
      .overrideProvider(REGISTRY)
      .useValue(new Registry([]))
      .compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(() => app.close());

  it('returns matches and the reference release used', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/airports/search?q=alp')
      .expect(200);
    expect(res.body.reference_release).toBe('2026-12-31');
    expect(res.body.airports).toEqual([airports[0]]);
  });
  it.each(['', '?q=a', '?q=ab&limit=0', '?q=ab&limit=51', '?q=ab&limit=x'])(
    'rejects invalid query %s',
    async (qs) => {
      const res = await request(app.getHttpServer())
        .get(`/v1/airports/search${qs}`)
        .expect(400);
      expect(res.body.code).toBe('INVALID_INPUT');
    },
  );
  it('reports ready when a release is loaded', async () => {
    await request(app.getHttpServer()).get('/ready').expect(200);
  });
});

describe('readiness without reference data', () => {
  it('is not ready when no airport release is loaded', async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AIRPORTS)
      .useValue(new AirportResolver([]))
      .overrideProvider(REGISTRY)
      .useValue(new Registry([]))
      .compile();
    const app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    const res = await request(app.getHttpServer()).get('/ready').expect(503);
    expect(res.body.message).toContain('airports');
    await app.close();
  });
});

try {
  process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));
} catch {
  // CI provides DATABASE_URL directly.
}

describe.skipIf(!process.env.DATABASE_URL)('airport storage', () => {
  it('stores a release immutably and serves the latest one', async () => {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    const label = `test-${randomUUID()}`;
    try {
      const first = await insertAirportRelease(pool, label, 'sum1', airports);
      expect(first.created).toBe(true);
      expect(
        (await insertAirportRelease(pool, label, 'sum1', airports)).created,
      ).toBe(false);
      await expect(
        insertAirportRelease(pool, label, 'other', airports),
      ).rejects.toThrow(/different content/);
      const latest = await loadLatestAirports(pool);
      expect(latest.release).toMatchObject({
        release: label,
        checksum: 'sum1',
      });
      expect(latest.airports).toHaveLength(2);
      const dup = [...airports, { ...airports[0], icao: 'ZZZZ' }];
      await expect(
        insertAirportRelease(pool, `${label}-dup`, 'sum2', dup),
      ).rejects.toThrow(/duplicate key/);
    } finally {
      await pool.query(
        'DELETE FROM airports WHERE reference_release_id IN (SELECT id FROM reference_data_releases WHERE release LIKE $1)',
        [`${label}%`],
      );
      await pool.query(
        'DELETE FROM reference_data_releases WHERE release LIKE $1',
        [`${label}%`],
      );
      await pool.end();
    }
  });
});
