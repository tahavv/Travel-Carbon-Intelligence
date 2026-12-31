import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { AIRPORTS } from '../src/reference-data/airports.controller.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { OBJECT_STORAGE } from '../src/review/object-storage.js';
import { syncRegistry } from '../src/review/registry-sync.js';
import { registry } from './helpers.js';

const TOKEN = 'test-internal-token';
const puts: string[] = [];

describe.skipIf(!process.env.DATABASE_URL)(
  'review workflow (/internal/*)',
  () => {
    let app: INestApplication;
    let pool: pg.Pool;
    const key = `t-${randomUUID().slice(0, 8)}`;
    const auth = { 'x-internal-token': TOKEN };
    const post = (
      url: string,
      body: object,
      h: Record<string, string> = auth,
    ) => request(app.getHttpServer()).post(url).set(h).send(body);

    beforeAll(async () => {
      process.env.INTERNAL_API_TOKEN = TOKEN;
      pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      const mod = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(AIRPORTS)
        .useValue(new AirportResolver([]))
        .overrideProvider(OBJECT_STORAGE)
        .useValue({ put: async (k: string) => void puts.push(k) })
        .compile();
      app = mod.createNestApplication();
      configureApp(app);
      await app.init();
    });
    afterAll(async () => {
      await pool.query('DELETE FROM review_decisions WHERE reviewer LIKE $1', [
        `${key}%`,
      ]);
      await pool.query(
        'DELETE FROM extraction_runs WHERE source_document_id IN (SELECT id FROM source_documents WHERE title = $1)',
        [key],
      );
      await pool.query('DELETE FROM source_documents WHERE title = $1', [key]);
      await pool.query(
        'DELETE FROM methodology_releases WHERE methodology_id IN (SELECT id FROM methodologies WHERE key = $1)',
        [key],
      );
      await pool.query('DELETE FROM methodologies WHERE key = $1', [key]);
      await pool.end();
      await app.close();
    });

    it('refuses every internal call without the internal credential', async () => {
      await post('/internal/sources', {}, {}).expect(401);
      await post(
        '/internal/sources',
        {},
        { 'x-internal-token': 'wrong-token-value' },
      ).expect(401);
      await request(app.getHttpServer())
        .get(`/internal/extractions/${randomUUID()}`)
        .expect(401);
    });

    it('registers a source once (checksum), stores the original, queues an extraction run', async () => {
      const body = {
        publisher: 'P',
        title: key,
        media_type: 'csv',
        filename: 'a.csv',
        content_base64: Buffer.from(`data ${key}`).toString('base64'),
      };
      const a = await post('/internal/sources', body).expect(200);
      expect(a.body).toMatchObject({
        created: true,
        license_review_status: 'pending',
      });
      expect(a.body.checksum_sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(puts).toContain(`${a.body.checksum_sha256}/a.csv`);
      expect(
        (await post('/internal/sources', body).expect(200)).body,
      ).toMatchObject({ created: false, id: a.body.id });
      const run = await post('/internal/extractions', {
        source_document_id: a.body.id,
      }).expect(202);
      expect(run.body.status).toBe('queued');
      const got = await request(app.getHttpServer())
        .get(`/internal/extractions/${run.body.id}`)
        .set(auth)
        .expect(200);
      expect(got.body.id).toBe(run.body.id);
      await post('/internal/extractions', {
        source_document_id: randomUUID(),
      }).expect(404);
      await post('/internal/sources', { ...body, filename: '../x' }).expect(
        400,
      );
    });

    it('syncs the Git registry without inventing data', async () => {
      expect(await syncRegistry(pool, registry)).toBeGreaterThanOrEqual(2);
      const r = await pool.query(
        "SELECT status, approved_by FROM methodology_releases r JOIN methodologies m ON m.id = r.methodology_id WHERE m.key = 'defra'",
      );
      expect(r.rows[0]).toMatchObject({
        status: 'approved',
        approved_by: 'registry-git',
      });
    });

    it('a release becomes approved only with review, a standing approve decision, licence and passing CI', async () => {
      const m = await pool.query(
        "INSERT INTO methodologies (key, name, activity_type, kind, publisher) VALUES ($1,'t','flight','internal','p') RETURNING id",
        [key],
      );
      const rel = await pool.query(
        "INSERT INTO methodology_releases (methodology_id, release, implementation_key, implementation_version, registry_path, package_hash, status, license_review_status) VALUES ($1,'1','k','0','p','h','draft','approved') RETURNING id",
        [m.rows[0].id],
      );
      const id = rel.rows[0].id;
      const src = await post('/internal/sources', {
        publisher: 'P',
        title: key,
        media_type: 'csv',
        filename: 'b.csv',
        content_base64: Buffer.from(`b ${key}`).toString('base64'),
      });
      const run = await post('/internal/extractions', {
        source_document_id: src.body.id,
      });
      const dec = (decision: string) =>
        post(`/internal/releases/${id}/decisions`, {
          reviewer: `${key}-reviewer`,
          decision,
          extraction_run_id: run.body.id,
        });

      await post(`/internal/releases/${id}/publish`, {
        ci_status: 'passed',
      }).expect(409); // still draft
      await post(`/internal/releases/${id}/submit-review`, {}).expect(200);
      await post(`/internal/releases/${id}/publish`, {
        ci_status: 'passed',
      }).expect(409); // no decision
      await dec('approve').expect(200);
      await post(`/internal/releases/${id}/publish`, {
        ci_status: 'failed',
      }).expect(409); // CI not green
      await dec('request_changes').expect(200);
      await post(`/internal/releases/${id}/publish`, {
        ci_status: 'passed',
      }).expect(409); // later objection stands
      await dec('approve').expect(200);
      const ok = await post(`/internal/releases/${id}/publish`, {
        ci_status: 'passed',
      }).expect(200);
      expect(ok.body).toMatchObject({
        status: 'approved',
        approved_by: `${key}-reviewer`,
      });
      await post(`/internal/releases/${id}/publish`, {
        ci_status: 'passed',
      }).expect(409); // already published
    });
  },
);
