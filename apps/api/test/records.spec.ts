import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { buildAuditExport } from '../src/audit/audit-export.js';
import { guardSourceReferences } from '../src/audit/redistribution-guard.js';
import {
  CALCULATION_RECORDS,
  CalculationRecordRepository,
} from '../src/calculations/calculation-record.repository.js';
import { REGISTRY } from '../src/methodologies/methodologies.controller.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { AIRPORTS } from '../src/reference-data/airports.controller.js';
import { syncRegistry } from '../src/review/registry-sync.js';
import { golden, registry } from './helpers.js';

const g = golden('defra');

describe('redistribution guard (FR-040)', () => {
  const refs = [{ source_id: 's', row: 3, excerpt: 'quoted text' }];
  it.each(['pending', 'rejected', undefined])(
    'withholds content when license is %s',
    (status) => {
      const [r] = guardSourceReferences(refs, () => status);
      expect(r).not.toHaveProperty('excerpt');
      expect(r).toMatchObject({ source_id: 's', row: 3 });
      expect(r.content_withheld).toMatch(/license_review_status=/);
    },
  );
  it.each(['approved', 'restricted'])('keeps content when %s', (status) => {
    expect(guardSourceReferences(refs, () => status)).toEqual(refs);
  });
});

describe.skipIf(!process.env.DATABASE_URL)(
  'calculation records (real database)',
  () => {
    let app: INestApplication;
    let pool: pg.Pool;
    const refRelease = `rec-${randomUUID().slice(0, 8)}`;
    const checksum = 'ab12'.repeat(16);
    const item = (id: string, extra: object = {}) => ({
      id,
      type: 'flight',
      methodology: { id: 'defra', version: '2026' },
      legs: [{ origin: 'AAA', destination: 'BBB' }],
      passengers: 2,
      cabin_class: 'economy',
      ...extra,
    });
    const post = (body: object) =>
      request(app.getHttpServer()).post('/v1/calculations').send(body);

    beforeAll(async () => {
      pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      await syncRegistry(pool, registry);
      await pool.query(
        `INSERT INTO reference_data_releases (dataset, release, source_url, checksum_sha256, license_review_status)
         VALUES ('airports', $1, 'test', $2, 'approved')`,
        [refRelease, checksum],
      );
      const mod = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(AIRPORTS)
        .useValue(
          new AirportResolver(g.airports, {
            id: 'x',
            release: refRelease,
            checksum,
          }),
        )
        .overrideProvider(CALCULATION_RECORDS)
        .useValue(new CalculationRecordRepository(pool))
        .compile();
      app = mod.createNestApplication();
      configureApp(app);
      await app.init();
    });
    afterAll(async () => {
      await app.close();
      // the fake release must not become the "latest" airport release of the dev database
      await pool.query(
        'DELETE FROM reference_data_releases WHERE release = $1',
        [refRelease],
      );
      await pool.end(); // test rows stay: calculation_records is append-only by design
    });

    it('stores every item, returns the same result by id, and links release + reference data', async () => {
      const res = await post({
        options: { include_audit: false },
        items: [
          item('ok'),
          { id: 'bad', type: 'flight', secret: 'do-not-keep' },
          {
            id: 'nope',
            type: 'flight',
            methodology: { id: 'zzz' },
            legs: [{ origin: 'AAA', destination: 'BBB' }],
            passengers: 1,
          },
        ],
      }).expect(200);
      const id: string = res.body.calculation_id;

      const rows = (
        await pool.query(
          'SELECT * FROM calculation_records WHERE request_id=$1 ORDER BY item_index',
          [id],
        )
      ).rows;
      expect(rows.map((r) => [r.item_id, r.status])).toEqual([
        ['ok', 'success'],
        ['bad', 'failed'],
        ['nope', 'unsupported'],
      ]);
      const ok = rows.find((r) => r.item_id === 'ok');
      expect(ok.methodology_release_id).toBeTruthy();
      expect(ok.provider_key).toBeNull();
      expect(ok.reference_release_ids).toHaveLength(1); // T121
      expect(ok.result_snapshot.audit).toBeDefined(); // stored although include_audit=false
      const bad = rows.find((r) => r.item_id === 'bad');
      expect(JSON.stringify(bad.input_snapshot)).not.toContain('do-not-keep');
      expect(rows.find((r) => r.item_id === 'nope').error_code).toBe(
        'UNKNOWN_METHODOLOGY',
      );

      const got = await request(app.getHttpServer())
        .get(`/v1/calculations/${id}`)
        .expect(200);
      expect(got.body.items).toEqual(res.body.items);
      expect(got.body.total).toEqual(res.body.total);
      const audited = await request(app.getHttpServer())
        .get(`/v1/calculations/${id}?include_audit=true`)
        .expect(200);
      expect(
        audited.body.items.find((i: { id: string }) => i.id === 'ok').audit,
      ).toBeDefined();
      await request(app.getHttpServer())
        .get(`/v1/calculations/${randomUUID()}`)
        .expect(404);
      await request(app.getHttpServer())
        .get('/v1/calculations/not-a-uuid')
        .expect(400);
    });

    it('records are immutable (T120)', async () => {
      const { body } = await post({ items: [item('imm')] }).expect(200);
      const q = (sql: string) => pool.query(sql, [body.calculation_id]);
      await expect(
        q("UPDATE calculation_records SET status='failed' WHERE request_id=$1"),
      ).rejects.toThrow(/append-only/);
      await expect(
        q('DELETE FROM calculation_records WHERE request_id=$1'),
      ).rejects.toThrow(/append-only/);
      await expect(pool.query('TRUNCATE calculation_records')).rejects.toThrow(
        /append-only/,
      );
    });

    it('a later request never alters an earlier record, and replay of an approved release matches', async () => {
      const first = (await post({ items: [item('a')] })).body;
      const before = (
        await pool.query(
          'SELECT * FROM calculation_records WHERE request_id=$1',
          [first.calculation_id],
        )
      ).rows;
      await post({ items: [item('a'), item('b')] }).expect(200);
      const after = (
        await pool.query(
          'SELECT * FROM calculation_records WHERE request_id=$1',
          [first.calculation_id],
        )
      ).rows;
      expect(after).toEqual(before);

      const rep = await request(app.getHttpServer())
        .get(`/v1/calculations/${first.calculation_id}/replay`)
        .expect(200);
      expect(rep.body[0]).toMatchObject({ mode: 'recomputed', matches: true });
    });

    it('does not recompute a non-approved release: stored result only (D1)', async () => {
      const { body } = await post({ items: [item('dep')] }).expect(200);
      const rel = app.get(REGISTRY).get('defra', '2026')!;
      const old = rel.release.status;
      (rel.release as { status: string }).status = 'deprecated';
      try {
        const rep = await request(app.getHttpServer())
          .get(`/v1/calculations/${body.calculation_id}/replay`)
          .expect(200);
        expect(rep.body[0]).toMatchObject({
          mode: 'stored_only',
          reason: 'release is deprecated',
        });
        expect(rep.body[0].recomputed).toBeUndefined();
      } finally {
        (rel.release as { status: string }).status = old;
      }
    });

    it('does not retain provider results (ADR 0005)', async () => {
      const res = await post({
        items: [{ ...item('p'), methodology: { id: 'google-tim' } }],
      }).expect(200);
      const n = await pool.query(
        'SELECT count(*)::int AS n FROM calculation_records WHERE request_id=$1 AND provider_key IS NOT NULL',
        [res.body.calculation_id],
      );
      expect(n.rows[0].n).toBe(0);
    });

    it('audit export keeps trace and passes the license guard', async () => {
      const { body } = await post({ items: [item('x')] }).expect(200);
      const repo = new CalculationRecordRepository(pool);
      const rows = await repo.load(body.calculation_id);
      const out = buildAuditExport(
        body.calculation_id,
        rows,
        app.get(REGISTRY),
      );
      expect(out.format).toBe('travel-emissions.audit-export/1');
      const refs = out.items[0].result.audit!.source_references;
      expect(refs.length).toBeGreaterThan(0);
      expect(refs[0]).toHaveProperty('excerpt'); // DEFRA license is approved

      const rel = app.get(REGISTRY).get('defra', '2026')!;
      const old = rel.release.license.review_status;
      (rel.release.license as { review_status: string }).review_status =
        'pending';
      try {
        const w = buildAuditExport(body.calculation_id, rows, app.get(REGISTRY))
          .items[0].result.audit!.source_references;
        expect(w.every((r) => !('excerpt' in r) && r.content_withheld)).toBe(
          true,
        );
      } finally {
        (rel.release.license as { review_status: string }).review_status = old;
      }
    });
  },
);
