import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { assertProductionConfig } from '../src/common/config.js';
import { metrics } from '../src/common/metrics.js';
import { providerHealth } from '../src/providers/health.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { AIRPORTS } from '../src/reference-data/airports.controller.js';
import { decodeUpload } from '../src/review/uploads.js';
import { golden } from './helpers.js';

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');

describe('upload validation', () => {
  it('accepts content matching its media type', () => {
    expect(decodeUpload('pdf', b64('%PDF-1.7 x')).length).toBeGreaterThan(0);
    expect(decodeUpload('csv', b64('a,b\n1,2'))).toBeInstanceOf(Buffer);
    expect(
      decodeUpload(
        'xlsx',
        b64(
          Buffer.concat([
            Buffer.from([0x50, 0x4b, 3, 4]),
            Buffer.from('xl/workbook.xml'),
          ]),
        ),
      ),
    ).toBeInstanceOf(Buffer);
  });
  it.each([
    ['pdf', b64('not a pdf')],
    ['xlsx', b64('PK plain')],
    ['csv', b64(Buffer.from([0x61, 0, 0x62]))],
    ['csv', b64(Buffer.from([0x01, 0x02, 0x03]))],
    ['csv', ''],
    ['csv', '***not base64***'],
  ] as const)('rejects %s with bad content', (type, content) => {
    expect(() => decodeUpload(type, content)).toThrow();
  });
  it('rejects over the size limit', () => {
    process.env.MAX_UPLOAD_BYTES = '4';
    try {
      expect(() => decodeUpload('csv', b64('12345'))).toThrow(/exceeds/);
    } finally {
      delete process.env.MAX_UPLOAD_BYTES;
    }
  });
});

describe('production config check', () => {
  const ok = { DATABASE_URL: 'x', INTERNAL_API_TOKEN: 'x'.repeat(32) };
  it('passes a safe config', () =>
    expect(() => assertProductionConfig(ok)).not.toThrow());
  it('names every problem without echoing values', () => {
    let msg = '';
    try {
      assertProductionConfig({
        INTERNAL_API_TOKEN: 'short-secret',
        API_AUTH: 'off',
      });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toMatch(/DATABASE_URL/);
    expect(msg).toMatch(/INTERNAL_API_TOKEN/);
    expect(msg).toMatch(/API_AUTH/);
    expect(msg).not.toContain('short-secret');
  });
});

describe('logging, metrics, provider health', () => {
  let app: INestApplication;
  const lines: string[] = [];
  const TOKEN = 'ops-test-internal-token-0123456789abcdef';
  beforeAll(async () => {
    process.env.INTERNAL_API_TOKEN = TOKEN;
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AIRPORTS)
      .useValue(
        new AirportResolver(golden('defra').airports, {
          id: 'f',
          release: 'f',
          checksum: 'f',
        }),
      )
      .compile();
    app = mod.createNestApplication();
    configureApp(app, { docs: false, log: (l) => lines.push(l) });
    await app.init();
  });
  beforeEach(() => {
    lines.length = 0;
    metrics.reset();
    providerHealth.reset();
  });
  afterAll(() => app.close());

  it('logs one JSON line with ids and error code, and nothing sensitive', async () => {
    const item = {
      id: 'a',
      type: 'flight',
      methodology: { id: 'defra', version: '2026' },
      legs: [{ origin: 'AAA', destination: 'BBB' }],
      passengers: 1,
    };
    const res = await request(app.getHttpServer())
      .post('/v1/calculations?secret=q')
      .set('x-request-id', 'req-1')
      .set('x-internal-token', 'do-not-log')
      .send({ items: [item] })
      .expect(200);
    const log = JSON.parse(lines[0]);
    expect(log).toMatchObject({
      request_id: 'req-1',
      status: 200,
      method: 'POST',
      path: '/v1/calculations',
      calculation_id: res.body.calculation_id,
    });
    expect(lines.join()).not.toMatch(/do-not-log|secret=q/);

    await request(app.getHttpServer())
      .post('/v1/calculations')
      .send({})
      .expect(400);
    expect(JSON.parse(lines[1]).error_code).toBe('INVALID_INPUT');
    expect(res.headers['x-request-id']).toBe('req-1');
  });

  it('counts requests and methodology usage/unsupported inputs', async () => {
    await request(app.getHttpServer())
      .post('/v1/calculations')
      .send({
        items: [
          {
            id: 'z',
            type: 'flight',
            methodology: { id: 'zzz' },
            legs: [{ origin: 'AAA', destination: 'BBB' }],
            passengers: 1,
          },
        ],
      })
      .expect(200);
    const text = metrics.render();
    expect(text).toMatch(
      /calculation_items_total\{.*error="UNKNOWN_METHODOLOGY".*status="unsupported"\} 1/,
    );
    expect(text).toMatch(
      /http_requests_total\{route="\/v1\/calculations",status="200"\} 1/,
    );
  });

  it('reports provider health on a protected internal route', async () => {
    providerHealth.record('google-tim', false, 'PROVIDER_UNAVAILABLE');
    providerHealth.record('google-tim', false, 'PROVIDER_UNAVAILABLE');
    await request(app.getHttpServer())
      .get('/internal/providers/health')
      .expect(401);
    const res = await request(app.getHttpServer())
      .get('/internal/providers/health')
      .set('x-internal-token', TOKEN)
      .expect(200);
    expect(res.body['google-tim']).toMatchObject({
      consecutive_failures: 2,
      last_error_code: 'PROVIDER_UNAVAILABLE',
    });
    expect(metrics.render()).toMatch(
      /provider_failures_total\{code="PROVIDER_UNAVAILABLE",provider="google-tim"\} 2/,
    );
    await request(app.getHttpServer()).get('/ready').expect(200); // provider trouble never affects readiness
  });

  it.skipIf(!process.env.DATABASE_URL)(
    'serves metrics only with the internal token, incl. extraction outcomes',
    async () => {
      await request(app.getHttpServer()).get('/internal/metrics').expect(401);
      const res = await request(app.getHttpServer())
        .get('/internal/metrics')
        .set('x-internal-token', TOKEN)
        .expect(200);
      expect(res.headers['content-type']).toMatch(/text\/plain/);
      expect(res.text).toMatch(/extraction_runs\{status=/);
    },
  );
});
