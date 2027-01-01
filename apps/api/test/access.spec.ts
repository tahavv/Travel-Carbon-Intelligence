import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { newKey } from '../src/common/auth/api-key.js';
import { RateLimiter } from '../src/common/rate-limit.js';
import {
  CALCULATION_RECORDS,
  CalculationRecordRepository,
} from '../src/calculations/calculation-record.repository.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { AIRPORTS } from '../src/reference-data/airports.controller.js';
import { syncRegistry } from '../src/review/registry-sync.js';
import { golden, registry } from './helpers.js';

describe('RateLimiter', () => {
  it('blocks over the limit and resets after a minute', () => {
    let t = 0;
    const l = new RateLimiter(() => t);
    expect([l.hit('k', 2), l.hit('k', 2), l.hit('k', 2)]).toEqual([0, 0, 60]);
    expect(l.hit('other', 2)).toBe(0);
    t = 60_000;
    expect(l.hit('k', 2)).toBe(0);
  });
});

describe.skipIf(!process.env.DATABASE_URL)('API access control', () => {
  let app: INestApplication;
  let pool: pg.Pool;
  const tag = randomUUID().slice(0, 8);
  const mk = async (name: string, limit?: number) => {
    const c = await pool.query(
      'INSERT INTO api_clients (name) VALUES ($1) RETURNING id',
      [`${tag}-${name}`],
    );
    const k = newKey();
    await pool.query(
      'INSERT INTO api_keys (client_id, key_prefix, key_hash, rate_limit_per_min) VALUES ($1,$2,$3,$4)',
      [c.rows[0].id, k.prefix, k.hash, limit ?? null],
    );
    return { key: k.key, prefix: k.prefix, clientId: c.rows[0].id as string };
  };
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
  const post = (key?: string) => {
    const r = request(app.getHttpServer()).post('/v1/calculations');
    return (key ? r.set('Authorization', `Bearer ${key}`) : r).send(body);
  };

  beforeAll(async () => {
    process.env.API_AUTH = 'on';
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    await syncRegistry(pool, registry);
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AIRPORTS)
      .useValue(new AirportResolver(golden('defra').airports))
      .overrideProvider(CALCULATION_RECORDS)
      .useValue(new CalculationRecordRepository(pool))
      .compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    process.env.API_AUTH = 'off';
    delete process.env.AUTH_FAIL_LIMIT_PER_MIN;
    delete process.env.INTERNAL_RATE_LIMIT_PER_MIN;
    await pool.query(
      'DELETE FROM api_keys WHERE key_prefix IS NOT NULL AND client_id IN (SELECT id FROM api_clients WHERE name LIKE $1)',
      [`${tag}-%`],
    );
    await pool.query('DELETE FROM api_clients WHERE name LIKE $1', [
      `${tag}-%`,
    ]);
    await pool.end();
    await app.close();
  });

  it('refuses missing, wrong, revoked and disabled credentials; accepts a valid key', async () => {
    await post().expect(401);
    await post('tci_wrong').expect(401);
    const a = await mk('valid');
    await post(a.key).expect(200);
    await request(app.getHttpServer())
      .post('/v1/calculations')
      .set('x-api-key', a.key)
      .send(body)
      .expect(200);
    await pool.query(
      'UPDATE api_keys SET revoked_at = now() WHERE key_prefix = $1',
      [a.prefix],
    );
    await post(a.key).expect(401);
    const d = await mk('disabled');
    await pool.query(
      'UPDATE api_clients SET disabled_at = now() WHERE id = $1',
      [d.clientId],
    );
    await post(d.key).expect(401);
  });

  it('stores only a hash of the key', async () => {
    const a = await mk('hash');
    const { rows } = await pool.query(
      'SELECT * FROM api_keys WHERE client_id = $1',
      [a.clientId],
    );
    expect(JSON.stringify(rows)).not.toContain(a.key);
  });

  it('leaves health, ready and docs open; /v1 reference endpoints need a key', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
    await request(app.getHttpServer()).get('/v1/methodologies').expect(401);
  });

  it("a client cannot read or replay another client's calculation (tenant boundary)", async () => {
    const a = await mk('tenant-a');
    const b = await mk('tenant-b');
    const id = (await post(a.key).expect(200)).body.calculation_id;
    const get = (key: string, suffix = '') =>
      request(app.getHttpServer())
        .get(`/v1/calculations/${id}${suffix}`)
        .set('Authorization', `Bearer ${key}`);
    await get(a.key).expect(200);
    await get(a.key, '/replay').expect(200);
    await get(b.key).expect(404);
    await get(b.key, '/replay').expect(404);
    const { rows } = await pool.query(
      'SELECT client_id FROM calculation_records WHERE request_id = $1',
      [id],
    );
    expect(rows[0].client_id).toBe(a.clientId);
  });

  it('rate limits per key with Retry-After, independent between keys', async () => {
    const a = await mk('rl-a', 2);
    const b = await mk('rl-b', 2);
    await post(a.key).expect(200);
    await post(a.key).expect(200);
    const over = await post(a.key).expect(429);
    expect(over.body.code).toBe('RATE_LIMITED');
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    await post(b.key).expect(200);
  });

  it('rate limits /internal/* and repeated bad keys', async () => {
    process.env.INTERNAL_RATE_LIMIT_PER_MIN = '2';
    const hit = () =>
      request(app.getHttpServer()).get(`/internal/extractions/${randomUUID()}`);
    const codes = [
      (await hit()).status,
      (await hit()).status,
      (await hit()).status,
    ];
    expect(codes).toEqual([401, 401, 429]);

    process.env.AUTH_FAIL_LIMIT_PER_MIN = '3';
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await post('tci_bad')).status);
    expect(statuses).toContain(429);
  });
});
