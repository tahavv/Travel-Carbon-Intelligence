import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { AIRPORTS } from '../src/reference-data/airports.controller.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { golden } from './helpers.js';

const g = golden('defra');
const leg = { origin: 'AAA', destination: 'BBB' };
const defraItem = (id: string, extra = {}) => ({
  id,
  type: 'flight',
  methodology: { id: 'defra', version: '2026' },
  legs: [leg],
  passengers: 1,
  cabin_class: 'economy',
  ...extra,
});
const ademeItem = {
  id: 'a',
  type: 'flight',
  methodology: { id: 'ademe' },
  legs: [{ ...leg, seat_band: '101-220' }],
  passengers: 1,
};

describe('POST /v1/calculations (real registry, fixture airports)', () => {
  let app: INestApplication;
  const post = (body: unknown) =>
    request(app.getHttpServer()).post('/v1/calculations').send(body);
  beforeAll(async () => {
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

  it('succeeds with the golden value and a compatible total', async () => {
    const res = await post({ items: [defraItem('d')] }).expect(200);
    expect(res.body.status).toBe('success');
    expect(res.body.items[0].emissions.value).toBeCloseTo(
      g.cases[0].expected_kg,
      9,
    );
    expect(res.body.total).toMatchObject({
      aggregation_status: 'compatible',
      unit: 'kg',
    });
    expect(res.body.items[0].audit).toBeUndefined();
  });

  it('include_audit adds the trace without changing numbers', async () => {
    const a = (await post({ items: [defraItem('d')] })).body;
    const b = (
      await post({ items: [defraItem('d')], options: { include_audit: true } })
    ).body;
    expect(b.items[0].audit.calculation_steps).toHaveLength(1);
    expect(b.items[0].emissions).toEqual(a.items[0].emissions);
  });

  it('rejects an invalid envelope with 400', async () => {
    await post({ items: [] }).expect(400);
  });

  it('keeps a bad item visible while good items still compute (partial)', async () => {
    const res = await post({
      items: [
        defraItem('ok'),
        { id: 'bad', type: 'flight' },
        { id: 'x', type: 'train' },
        defraItem('m', { methodology: { id: 'defra', version: '1999' } }),
      ],
    }).expect(200);
    expect(res.body.status).toBe('partial');
    expect(res.body.items.map((i: { status: string }) => i.status)).toEqual([
      'success',
      'failed',
      'unsupported',
      'unsupported',
    ]);
    expect(res.body.items[1].error.code).toBe('INVALID_INPUT');
    expect(res.body.items[2].error.code).toBe('UNKNOWN_ACTIVITY_TYPE');
    expect(res.body.items[3].error.code).toBe('METHODOLOGY_VERSION_NOT_FOUND');
    expect(res.body.total).toMatchObject({
      aggregation_status: 'partial',
      included_item_ids: ['ok'],
    });
    expect(res.body.total.excluded_items).toHaveLength(3);
  });

  it('never mixes methodologies: DEFRA + ADEME totals are not summed', async () => {
    const res = await post({ items: [defraItem('d'), ademeItem] }).expect(200);
    expect(
      res.body.items.map(
        (i: { methodology: { id: string } }) => i.methodology.id,
      ),
    ).toEqual(['defra', 'ademe']);
    expect(res.body.total.value).toBeCloseTo(
      res.body.items[0].emissions.value,
      12,
    );
    expect(res.body.total.excluded_items).toEqual([
      { id: 'a', reason: 'boundary contains "unknown"' },
    ]);
  });

  it('is deterministic apart from calculation_id', async () => {
    const strip = (b: { calculation_id: string }) => ({
      ...b,
      calculation_id: '',
    });
    const a = (
      await post({
        items: [defraItem('d'), ademeItem],
        options: { include_audit: true },
      })
    ).body;
    const b = (
      await post({
        items: [defraItem('d'), ademeItem],
        options: { include_audit: true },
      })
    ).body;
    expect(JSON.stringify(strip(a))).toBe(JSON.stringify(strip(b)));
  });

  it('reports the release it resolved when no version is pinned', async () => {
    const res = await post({
      items: [defraItem('d', { methodology: { id: 'defra' } })],
    }).expect(200);
    expect(res.body.items[0].methodology.version).toBe('2026');
    expect(res.body.items[0].assumptions.join()).toMatch(
      /not pinned: resolved to release 2026/,
    );
  });
});
