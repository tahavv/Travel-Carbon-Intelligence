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
import {
  adminLogin,
  cand,
  cleanupAdmins,
  cleanupTitle,
  createReviewApp,
  csvSource,
  memoryStorage,
  registry,
  seedRun,
} from './helpers.js';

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

describe.skipIf(!process.env.DATABASE_URL)(
  'release gate with value decisions (admin console)',
  () => {
    let app: INestApplication;
    let pool: pg.Pool;
    const key = `rg-${randomUUID().slice(0, 8)}`;
    const storage = memoryStorage();
    const tok = { 'x-internal-token': TOKEN };
    let relId: string;
    let runId: string;
    let cookie: string;
    const http = () => request(app.getHttpServer());

    beforeAll(async () => {
      process.env.INTERNAL_API_TOKEN = TOKEN;
      pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      ({ app } = await createReviewApp(storage));
      cookie = (await adminLogin(app, pool, 'Gate Admin')).cookie;
      const m = await pool.query(
        "INSERT INTO methodologies (key, name, activity_type, kind, publisher) VALUES ($1,'t','flight','internal','p') RETURNING id",
        [key],
      );
      relId = (
        await pool.query(
          "INSERT INTO methodology_releases (methodology_id, release, implementation_key, implementation_version, registry_path, package_hash, status, license_review_status) VALUES ($1,'1','k','0','p','h','draft','approved') RETURNING id",
          [m.rows[0].id],
        )
      ).rows[0].id;
      const src = (
        await http().post('/internal/sources').set(tok).send(csvSource(key))
      ).body.id;
      runId = await seedRun(pool, storage, src, {
        candidates: [cand('c1'), cand('c2')],
      });
    });
    afterAll(async () => {
      await pool.query(
        "DELETE FROM admin_audit_log WHERE object_id = $1 OR details->>'extraction_run_id' = $2",
        [relId, runId],
      );
      await pool.query(
        'DELETE FROM review_decisions WHERE methodology_release_id = $1',
        [relId],
      );
      await cleanupTitle(pool, key);
      await pool.query('DELETE FROM methodology_releases WHERE id = $1', [
        relId,
      ]);
      await pool.query('DELETE FROM methodologies WHERE key = $1', [key]);
      await cleanupAdmins(pool);
      await pool.end();
      await app.close();
    });

    const decide = (h: Record<string, string>, body: object = {}) =>
      http()
        .post(`/internal/releases/${relId}/decisions`)
        .set(h)
        .send({ decision: 'approve', extraction_run_id: runId, ...body });

    it('lists releases by status (400 on a bad status) and audits submit', async () => {
      const draft = await http()
        .get('/internal/releases?status=draft')
        .set(tok)
        .expect(200);
      expect(draft.body.items.map((r: { id: string }) => r.id)).toContain(
        relId,
      );
      await http().get('/internal/releases?status=nope').set(tok).expect(400);
      await http().get('/internal/releases').expect(401);
      await http()
        .post(`/internal/releases/${relId}/submit-review`)
        .set({ Cookie: cookie })
        .send({})
        .expect(200);
      const a = await pool.query(
        "SELECT actor, details FROM admin_audit_log WHERE action='release.decide' AND object_id=$1",
        [relId],
      );
      expect(a.rows).toEqual([
        { actor: 'Gate Admin', details: { step: 'submit_for_review' } },
      ]);
    });

    it('approve is refused 409 while the run has undecided values, listing them', async () => {
      const r = await decide({ Cookie: cookie });
      expect(r.status).toBe(409);
      expect(r.body.details).toEqual([
        { candidate_id: 'c1' },
        { candidate_id: 'c2' },
      ]);
      await pool.query(
        "INSERT INTO value_decisions (run_id, candidate_id, decision, approver, approver_type, checks) VALUES ($1,'c1','accept','h','human','{x}')",
        [runId],
      );
      expect((await decide({ Cookie: cookie })).body.details).toEqual([
        { candidate_id: 'c2' },
      ]);
      // a non-approving decision is still allowed
      await decide({ Cookie: cookie }, { decision: 'request_changes' }).expect(
        200,
      );
    });

    it('admin actor: body reviewer ignored, type human, checks stored; AI needs checks', async () => {
      await pool.query(
        "INSERT INTO value_decisions (run_id, candidate_id, decision, approver, approver_type, checks) VALUES ($1,'c2','reject','h','human','{x}')",
        [runId],
      );
      await decide(
        { Cookie: cookie },
        { reviewer: 'Mallory', approver_type: 'ai' },
      ).expect(200);
      const d = await pool.query(
        "SELECT reviewer, approver_type, checks FROM review_decisions WHERE methodology_release_id=$1 AND decision='approve'",
        [relId],
      );
      expect(d.rows).toEqual([
        {
          reviewer: 'Gate Admin',
          approver_type: 'human',
          checks: ['evidence reviewed'],
        },
      ]);
      const ai = await decide(tok, {
        reviewer: 'agent-7',
        approver_type: 'ai',
      });
      expect(ai.status).toBe(400);
      await decide(tok, {
        reviewer: 'agent-7',
        approver_type: 'ai',
        checks: ['spot-checked 2 rows'],
      }).expect(200);
      expect((await decide(tok)).status).toBe(400); // service must name the reviewer
      const last = await pool.query(
        "SELECT reviewer, approver_type, checks FROM review_decisions WHERE reviewer='agent-7'",
      );
      expect(last.rows[0]).toEqual({
        reviewer: 'agent-7',
        approver_type: 'ai',
        checks: ['spot-checked 2 rows'],
      });
    });

    it('publish by admin records approved_by and an audit row; decisions are audited', async () => {
      await decide({ Cookie: cookie }).expect(200);
      const p = await http()
        .post(`/internal/releases/${relId}/publish`)
        .set({ Cookie: cookie })
        .send({ ci_status: 'passed' })
        .expect(200);
      expect(p.body).toMatchObject({
        status: 'approved',
        approved_by: 'Gate Admin',
      });
      const a = await pool.query(
        'SELECT action FROM admin_audit_log WHERE object_id=$1 ORDER BY id',
        [relId],
      );
      expect(a.rows.map((r) => r.action)).toContain('release.publish');
      expect(
        a.rows.filter((r) => r.action === 'release.decide').length,
      ).toBeGreaterThanOrEqual(4);
      const stage = (
        await http().get(`/internal/runs/${runId}`).set(tok)
      ).body.stages.find((s: { stage: string }) => s.stage === 'publish');
      expect(stage.status).toBe('succeeded');
      expect(stage.details.release_id).toBe(relId);
    });
  },
);
