import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { AIRPORTS } from '../src/reference-data/airports.controller.js';
import { golden } from './helpers.js';

const g = golden('defra');
const TOKEN = 'console-calc-token-console-calc-token';
const item = (id: string, m: object, extra = {}) => ({
  id,
  type: 'flight',
  methodology: m,
  legs: [{ origin: 'AAA', destination: 'BBB' }],
  passengers: 2,
  ...extra,
});

describe('admin console calculation facade (spec 004)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const internal = (r: request.Test) => r.set('x-internal-token', TOKEN);
  beforeAll(async () => {
    process.env.INTERNAL_API_TOKEN = TOKEN;
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AIRPORTS)
      .useValue(
        new AirportResolver(g.airports, {
          id: 'f',
          release: 'f',
          checksum: 'f',
        }),
      )
      .compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(() => app.close());

  it('refuses without an internal credential', async () => {
    await http().get('/internal/console/methodologies').expect(401);
    await http().post('/internal/console/calculations').send({}).expect(401);
    await http().get('/internal/console/airports/search?q=AA').expect(401);
  });

  it('parity: same request gives the identical result as POST /v1/calculations', async () => {
    const body = {
      options: { include_audit: true },
      items: [
        item('d', { id: 'defra', version: '2026' }, { cabin_class: 'economy' }),
        item(
          'a',
          { id: 'ademe' },
          {
            legs: [{ origin: 'AAA', destination: 'BBB', seat_band: '101-220' }],
          },
        ),
        item('t', { id: 'tim' }, { cabin_class: 'economy' }),
        item('bad', { id: 'nope' }),
      ],
    };
    const v1 = (await http().post('/v1/calculations').send(body).expect(200))
      .body;
    const con = (
      await internal(http().post('/internal/console/calculations'))
        .send(body)
        .expect(200)
    ).body;
    const strip = ({ calculation_id: _id, ...rest }: Record<string, unknown>) =>
      rest;
    expect(strip(con)).toEqual(strip(v1));
    expect(con.items.map((i: { status: string }) => i.status)).toContain(
      'success',
    );
  });

  it('returns the API error envelope for a malformed request', async () => {
    const res = await internal(http().post('/internal/console/calculations'))
      .send({ items: [] })
      .expect(400);
    expect(res.body.code).toBe('INVALID_INPUT');
  });

  it('lists registry methodologies with input descriptors, plus the TIM provider', async () => {
    const { methodologies } = (
      await internal(http().get('/internal/console/methodologies')).expect(200)
    ).body;
    const by = Object.fromEntries(
      methodologies.map((m: { id: string }) => [m.id, m]),
    );
    expect(Object.keys(by)).toEqual(
      expect.arrayContaining(['defra', 'ademe', 'tim']),
    );
    const fields = (m: {
      releases: {
        input_fields: { name: string; required: boolean; options?: string[] }[];
      }[];
    }) =>
      Object.fromEntries(m.releases[0].input_fields.map((f) => [f.name, f]));
    const defra = fields(by.defra);
    expect(defra.cabin_class.options).toEqual([
      'economy',
      'premium_economy',
      'business',
      'first',
    ]);
    expect(defra.seat_band).toBeUndefined();
    const ademe = fields(by.ademe);
    expect(ademe.seat_band).toMatchObject({ required: true });
    expect(ademe.propulsion).toMatchObject({ required: false });
    expect(by.tim.kind).toBe('external_provider');
    expect(by.tim.input_fields.map((f: { name: string }) => f.name)).toEqual(
      expect.arrayContaining([
        'operating_carrier',
        'flight_number',
        'cabin_class',
      ]),
    );
  });

  it('public GET /v1/methodologies exposes the same descriptors per release', async () => {
    const { methodologies } = (
      await http().get('/v1/methodologies').expect(200)
    ).body;
    const ademe = methodologies.find((m: { id: string }) => m.id === 'ademe');
    expect(
      ademe.releases[0].input_fields.some(
        (f: { name: string }) => f.name === 'seat_band',
      ),
    ).toBe(true);
  });

  it('airport search returns the stored airports', async () => {
    const a = (
      await internal(
        http().get('/internal/console/airports/search?q=AAA'),
      ).expect(200)
    ).body;
    const v1 = (await http().get('/v1/airports/search?q=AAA').expect(200)).body;
    expect(a).toEqual(v1);
    expect(a.airports.length).toBeGreaterThan(0);
  });
});
