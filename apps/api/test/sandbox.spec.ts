import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { newKey } from '../src/common/auth/api-key.js';
import { assertProductionConfig } from '../src/common/config.js';
import { buildOpenApi } from '../src/openapi.js';
import {
  CALCULATION_RECORDS,
  CalculationRecordRepository,
} from '../src/calculations/calculation-record.repository.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { AIRPORTS } from '../src/reference-data/airports.controller.js';
import { syncRegistry } from '../src/review/registry-sync.js';
import { golden, registry } from './helpers.js';

const DEV_KEY = 'tci_dev_prefill_key_for_tests';
const DEV_TOKEN = 'dev-internal-token-for-tests-0123456789';
type Json = Record<string, unknown>;

// Scalar embeds its configuration as JSON in the served page.
const pageConfig = (html: string): Json => {
  const start = html.indexOf("createApiReference('#app', ");
  const end = html.indexOf('</script>', start);
  if (start < 0) throw new Error('no reference config in page');
  const text = html.slice(start + "createApiReference('#app', ".length, end);
  return JSON.parse(text.slice(0, text.lastIndexOf('}') + 1)) as Json;
};

const apps: INestApplication[] = [];
const mk = async (opts: {
  docs: boolean;
  locked?: boolean;
  records?: CalculationRecordRepository;
}) => {
  let b = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AIRPORTS)
    .useValue(new AirportResolver(golden('defra').airports));
  if (opts.records)
    b = b.overrideProvider(CALCULATION_RECORDS).useValue(opts.records);
  const app = (await b.compile()).createNestApplication();
  configureApp(app, { docs: opts.docs, locked: opts.locked });
  await app.init();
  apps.push(app);
  return request(app.getHttpServer());
};
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
  for (const k of ['DEV_API_KEY', 'DEV_INTERNAL_TOKEN', 'CALCULATION_RECORDS'])
    delete process.env[k];
});

const body = {
  items: [
    {
      id: 'a',
      type: 'flight',
      methodology: { id: 'defra', version: '2026' },
      legs: [{ origin: 'AAA', destination: 'BBB' }],
      passengers: 1,
    },
  ],
};
const internalPaths = (doc: { paths: Json }) =>
  Object.keys(doc.paths).filter((p) => p.startsWith('/internal'));

describe('US1: locked production reference', () => {
  it('sc1/FR-002: reference and openapi.json list only public endpoints', async () => {
    process.env.API_AUTH = 'on';
    const api = await mk({ docs: true, locked: true });
    const doc = (await api.get('/openapi.json').expect(200)).body;
    expect(internalPaths(doc)).toEqual([]);
    expect(Object.keys(doc.paths)).toContain('/v1/calculations');
    expect(JSON.stringify(doc)).not.toMatch(/\/internal|x-internal-token/);
    expect(buildOpenApi()).toEqual(buildOpenApi({ internal: false }));
    await api.get('/docs').expect(200);
  });

  it('sc2/edge: a request without a key, or to an internal path, is refused like any client', async () => {
    process.env.API_AUTH = 'on';
    const api = await mk({ docs: true, locked: true });
    const r = await api
      .post('/v1/calculations')
      .set('Referer', 'http://localhost/docs')
      .send(body)
      .expect(401);
    expect(r.body.code).toBe('UNAUTHORIZED');
    await api
      .post('/internal/sources')
      .set('Referer', 'http://localhost/docs')
      .send({})
      .expect(401);
    await api
      .get('/v1/calculations/x')
      .set('Authorization', 'Bearer tci_revoked_or_unknown')
      .expect(401);
  });

  it('sc4/sc5/FR-004/005: locked page targets its own origin and keeps/prefills nothing', async () => {
    process.env.DEV_API_KEY = DEV_KEY; // even if set, a locked page must not use it
    process.env.DEV_INTERNAL_TOKEN = DEV_TOKEN;
    const api = await mk({ docs: true, locked: true });
    const html = (await api.get('/docs').expect(200)).text;
    const cfg = pageConfig(html);
    expect(cfg.persistAuth).toBe(false);
    expect(cfg.hideClientButton).toBe(true);
    expect(cfg.isEditable).toBe(false);
    expect(cfg.telemetry).toBe(false);
    expect(cfg).not.toHaveProperty('proxyUrl');
    expect(cfg).not.toHaveProperty('url');
    expect(cfg).not.toHaveProperty('sources');
    expect(cfg).not.toHaveProperty('authentication');
    expect(cfg).not.toHaveProperty('servers');
    expect((cfg.content as { servers: unknown }).servers).toEqual([
      { url: '/' },
    ]);
    expect(html).not.toContain(DEV_KEY);
    expect(html).not.toContain(DEV_TOKEN);
  });
});

describe('US2: development reference', () => {
  it('sc1/FR-006: prefills both credentials and persists typed ones', async () => {
    process.env.DEV_API_KEY = DEV_KEY;
    process.env.DEV_INTERNAL_TOKEN = DEV_TOKEN;
    const api = await mk({ docs: true });
    const cfg = pageConfig((await api.get('/docs').expect(200)).text);
    expect(cfg.persistAuth).toBe(true);
    const schemes = (
      cfg.authentication as { securitySchemes: Record<string, Json> }
    ).securitySchemes;
    expect(schemes.apiKey.token).toBe(DEV_KEY);
    expect(schemes.internalToken.value).toBe(DEV_TOKEN);
  });

  it('sc3/edge: unset or empty credentials => no prefill, reference still works', async () => {
    process.env.DEV_API_KEY = '';
    const api = await mk({ docs: true });
    const cfg = pageConfig((await api.get('/docs').expect(200)).text);
    expect(cfg.persistAuth).toBe(true);
    expect(cfg).not.toHaveProperty('authentication');
  });

  it('sc4/FR-007: lists internal endpoints alongside public ones, with the internal credential scheme', async () => {
    const api = await mk({ docs: true });
    const doc = (await api.get('/openapi.json').expect(200)).body;
    expect(internalPaths(doc)).toEqual(
      expect.arrayContaining([
        '/internal/sources',
        '/internal/extractions',
        '/internal/extractions/{id}',
        '/internal/releases/{id}/submit-review',
        '/internal/releases/{id}/decisions',
        '/internal/releases/{id}/publish',
        '/internal/metrics',
        '/internal/providers/health',
      ]),
    );
    expect(Object.keys(doc.paths)).toContain('/v1/calculations');
    expect(doc.components.securitySchemes.internalToken).toMatchObject({
      type: 'apiKey',
      in: 'header',
      name: 'x-internal-token',
    });
  });
});

describe('US3: unsafe configuration and disabled reference', () => {
  it('sc1/FR-008/009/SC-004: production refuses dev credential settings, naming them, never the value', () => {
    const ok = { DATABASE_URL: 'x', INTERNAL_API_TOKEN: 'x'.repeat(32) };
    for (const name of ['DEV_API_KEY', 'DEV_INTERNAL_TOKEN']) {
      let msg = '';
      try {
        assertProductionConfig({ ...ok, [name]: 'super-secret-value' });
      } catch (e) {
        msg = (e as Error).message;
      }
      expect(msg).toContain(name);
      expect(msg).not.toContain('super-secret-value');
    }
    expect(() =>
      assertProductionConfig({
        ...ok,
        DEV_API_KEY: '',
        DEV_INTERNAL_TOKEN: '',
      }),
    ).not.toThrow();
  });

  it('sc2: reference disabled => /docs and /openapi.json are not found', async () => {
    const api = await mk({ docs: false, locked: true });
    await api.get('/docs').expect(404);
    await api.get('/openapi.json').expect(404);
  });
});

describe.skipIf(!process.env.DATABASE_URL)(
  'US1 with a database: reference calls are ordinary calls',
  () => {
    const tag = randomUUID().slice(0, 8);
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    afterAll(async () => {
      await pool.query(
        'DELETE FROM api_keys WHERE client_id IN (SELECT id FROM api_clients WHERE name LIKE $1)',
        [`${tag}-%`],
      );
      await pool.query('DELETE FROM api_clients WHERE name LIKE $1', [
        `${tag}-%`,
      ]);
      await pool.end();
    });
    const client = async (name: string, limit?: number) => {
      const c = await pool.query(
        'INSERT INTO api_clients (name) VALUES ($1) RETURNING id',
        [`${tag}-${name}`],
      );
      const k = newKey();
      await pool.query(
        'INSERT INTO api_keys (client_id, key_prefix, key_hash, rate_limit_per_min) VALUES ($1,$2,$3,$4)',
        [c.rows[0].id, k.prefix, k.hash, limit ?? null],
      );
      return { key: k.key, id: c.rows[0].id as string };
    };
    const prod = async () => {
      process.env.API_AUTH = 'on';
      await syncRegistry(pool, registry);
      return mk({
        docs: true,
        locked: true,
        records: new CalculationRecordRepository(pool),
      });
    };

    it('sc3: valid key from the reference => same result and recorded, as outside it', async () => {
      const api = await prod();
      const c = await client('valid');
      const plain = await api
        .post('/v1/calculations')
        .set('Authorization', `Bearer ${c.key}`)
        .send(body)
        .expect(200);
      const fromRef = await api
        .post('/v1/calculations')
        .set('Authorization', `Bearer ${c.key}`)
        .set('Referer', 'http://localhost/docs')
        .send(body)
        .expect(200);
      const strip = (b: Json) => ({ ...b, calculation_id: undefined });
      expect(strip(fromRef.body)).toEqual(strip(plain.body));
      const { rows } = await pool.query(
        'SELECT count(*)::int n FROM calculation_records WHERE client_id = $1',
        [c.id],
      );
      expect(rows[0].n).toBe(2);
    });

    it('edge: revoked key refused; rate limit gives the standard 429', async () => {
      const api = await prod();
      const rev = await client('revoked');
      await pool.query(
        'UPDATE api_keys SET revoked_at = now() WHERE client_id = $1',
        [rev.id],
      );
      await api
        .post('/v1/calculations')
        .set('Authorization', `Bearer ${rev.key}`)
        .send(body)
        .expect(401);
      const lim = await client('limited', 1);
      const go = () =>
        api
          .post('/v1/calculations')
          .set('Authorization', `Bearer ${lim.key}`)
          .set('Referer', 'http://localhost/docs')
          .send(body);
      await go().expect(200);
      const r = await go().expect(429);
      expect(r.body.code).toBe('RATE_LIMITED');
      expect(r.headers['retry-after']).toBeDefined();
    });
  },
);
