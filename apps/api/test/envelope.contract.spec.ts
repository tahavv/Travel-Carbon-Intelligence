import { readFileSync } from 'node:fs';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ERROR_CODES } from '@travel-emissions/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { AIRPORTS } from '../src/reference-data/airports.controller.js';
import { REGISTRY } from '../src/methodologies/methodologies.controller.js';
import { Registry } from '../src/methodologies/registry-loader.js';
import { READINESS_CHECKS } from '../src/health/ready.controller.js';

const item = {
  id: 'f1',
  type: 'flight',
  methodology: { id: 'some-method' },
  legs: [{ origin: 'AAA', destination: 'BBB' }],
  passengers: 1,
};

async function makeApp(checks: unknown[] = []): Promise<INestApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(READINESS_CHECKS)
    .useValue(checks)
    .overrideProvider(AIRPORTS)
    .useValue(new AirportResolver([]))
    .overrideProvider(REGISTRY)
    .useValue(new Registry([]))
    .compile();
  const app = mod.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

describe('HTTP envelope contract', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await makeApp();
  });
  afterAll(() => app.close());

  it('serves liveness and readiness', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .expect(200, { status: 'ok' });
    await request(app.getHttpServer())
      .get('/ready')
      .expect(200, { status: 'ready', checks: {} });
  });

  it.each([
    ['missing items', {}],
    ['empty items', { items: [] }],
    ['unknown field', { items: [item], nope: 1 }],
  ])(
    'rejects an invalid envelope (%s) with 400 INVALID_INPUT',
    async (_n, body) => {
      const res = await request(app.getHttpServer())
        .post('/v1/calculations')
        .send(body)
        .expect(400);
      expect(res.body.code).toBe('INVALID_INPUT');
      expect(res.body.details.length).toBeGreaterThan(0);
    },
  );

  it('rejects malformed JSON with 400 INVALID_INPUT', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/calculations')
      .set('Content-Type', 'application/json')
      .send('{bad')
      .expect(400);
    expect(res.body.code).toBe('INVALID_INPUT');
  });

  it('accepts a valid envelope; an unknown methodology fails only that item', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/calculations')
      .send({ items: [item] })
      .expect(200);
    expect(res.body.status).toBe('failed');
    expect(res.body.items[0]).toMatchObject({
      status: 'unsupported',
      error: { code: 'UNKNOWN_METHODOLOGY' },
    });
    expect(res.body.items[0].emissions).toBeUndefined();
  });

  it('returns the standard error body for unknown routes', async () => {
    const res = await request(app.getHttpServer()).get('/nope').expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });
});

describe('readiness with a failing dependency', () => {
  it('returns 503', async () => {
    const app = await makeApp([
      { name: 'db', check: () => Promise.reject(new Error('down')) },
    ]);
    const res = await request(app.getHttpServer()).get('/ready').expect(503);
    expect(res.body.message).toContain('db');
    await app.close();
  });
});

describe('generated OpenAPI', () => {
  it('describes the implemented endpoints and the contract schemas', async () => {
    const app = await makeApp();
    const doc = (
      await request(app.getHttpServer()).get('/openapi.json').expect(200)
    ).body;
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/health',
        '/ready',
        '/v1/calculations',
        '/v1/methodologies',
      ]),
    );
    // Admin console routes (spec 003) never appear in the description; /internal is listed in dev only (spec 002, locked prod omits it).
    expect(
      Object.keys(doc.paths).filter(
        (p) => p.startsWith('/admin'),
      ),
    ).toEqual([]);
    expect(Object.keys(doc.components.schemas)).toEqual(
      expect.arrayContaining([
        'Error',
        'CalculationRequest',
        'FlightItem',
        'ItemResult',
        'CalculationResponse',
      ]),
    );
    expect(doc.components.schemas.CalculationRequest.required).toContain(
      'items',
    );
    await request(app.getHttpServer()).get('/docs').expect(200);
    await app.close();
  });

  it('keeps the error codes in sync with the design contract', () => {
    const yaml = readFileSync(
      new URL(
        '../../../specs/001-travel-emissions-mvp/contracts/openapi.yaml',
        import.meta.url,
      ),
      'utf8',
    );
    for (const code of ERROR_CODES) expect(yaml, code).toContain(`- ${code}`);
  });
});
