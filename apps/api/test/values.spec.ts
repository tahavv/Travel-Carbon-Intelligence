import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanupAdmins,
  adminLogin,
  cand,
  cleanupTitle,
  createReviewApp,
  csvSource,
  memoryStorage,
  seedRun,
} from './helpers.js';

const TOKEN = 'test-internal-token';

describe.skipIf(!process.env.DATABASE_URL)(
  'value decisions (/internal/runs/:id/values)',
  () => {
    let app: INestApplication;
    let pool: pg.Pool;
    const key = `val-${randomUUID().slice(0, 8)}`;
    const storage = memoryStorage();
    let sourceId: string;
    let cookie: string;
    const tok = { 'x-internal-token': TOKEN };
    const get = (u: string, h: Record<string, string> = tok) =>
      request(app.getHttpServer()).get(u).set(h);
    const put = (u: string, b: object, h: Record<string, string> = tok) =>
      request(app.getHttpServer()).put(u).set(h).send(b);
    const newRun = (n = 2, status = 'review') =>
      seedRun(pool, storage, sourceId, {
        status,
        candidates: Array.from({ length: n }, (_, i) => cand(`c${i + 1}`)),
        flags: [
          {
            candidate_id: 'c1',
            code: 'OUT_OF_RANGE',
            severity: 'warning',
            message: 'high',
          },
        ],
      });
    const url = (run: string, c: string) =>
      `/internal/runs/${run}/values/${c}/decision`;

    beforeAll(async () => {
      process.env.INTERNAL_API_TOKEN = TOKEN;
      pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      ({ app } = await createReviewApp(storage));
      sourceId = (
        await request(app.getHttpServer())
          .post('/internal/sources')
          .set(tok)
          .send(csvSource(key))
      ).body.id;
      cookie = (await adminLogin(app, pool, 'Val Reviewer')).cookie;
    });
    afterAll(async () => {
      await pool.query(
        "DELETE FROM admin_audit_log WHERE object_type='run' AND object_id IN (SELECT id::text FROM extraction_runs WHERE created_by='seed')",
      );
      await cleanupTitle(pool, key);
      await cleanupAdmins(pool);
      await pool.end();
      await app.close();
    });

    it('lists draft candidates merged with flags and decisions', async () => {
      const run = await newRun();
      await put(
        url(run, 'c2'),
        { decision: 'reject', expected_version: 0 },
        { Cookie: cookie },
      ).expect(200);
      const items = (await get(`/internal/runs/${run}/values`).expect(200)).body
        .items;
      expect(items).toHaveLength(2);
      expect(items[0]).toMatchObject({
        candidate_id: 'c1',
        kind: 'factor',
        unit: 'kgCO2e/passenger.km',
        decision: null,
      });
      expect(items[0].flags).toHaveLength(1);
      expect(items[0].evidence).toHaveLength(1);
      expect(items[1].decision).toMatchObject({
        decision: 'reject',
        approver: 'Val Reviewer',
        version: 1,
      });
    });

    it('admin decision records session name and human; checks default; audit written', async () => {
      const run = await newRun(3);
      const d = (
        await put(
          url(run, 'c1'),
          {
            decision: 'accept',
            note: 'ok',
            expected_version: 0,
            approver: 'Mallory',
          },
          { Cookie: cookie },
        ).expect(200)
      ).body;
      expect(d).toMatchObject({
        candidate_id: 'c1',
        decision: 'accept',
        approver: 'Val Reviewer',
        approver_type: 'human',
        checks: ['evidence reviewed'],
        note: 'ok',
        version: 1,
      });
      const a = await pool.query(
        "SELECT actor, details FROM admin_audit_log WHERE action='value.decide' AND object_id=$1",
        [run],
      );
      expect(a.rows[0]).toMatchObject({
        actor: 'Val Reviewer',
        details: { candidate_id: 'c1', decision: 'accept' },
      });
    });

    it('refuses a replacement value: strict body → 400', async () => {
      const run = await newRun();
      for (const extra of [
        { value: 9 },
        { replacement_value: 1 },
        { unit: 'kg' },
      ]) {
        const r = await put(
          url(run, 'c1'),
          { decision: 'accept', expected_version: 0, ...extra },
          { Cookie: cookie },
        );
        expect(r.status).toBe(400);
      }
      expect(
        (
          await put(
            url(run, 'c1'),
            { decision: 'maybe', expected_version: 0 },
            { Cookie: cookie },
          )
        ).status,
      ).toBe(400);
      expect(
        (await put(url(run, 'c1'), { decision: 'accept' }, { Cookie: cookie }))
          .status,
      ).toBe(400);
    });

    it('expected_version mismatch → 409 with the current decision; matching version bumps', async () => {
      const run = await newRun();
      await put(
        url(run, 'c1'),
        { decision: 'accept', expected_version: 0 },
        { Cookie: cookie },
      ).expect(200);
      const stale = await put(
        url(run, 'c1'),
        { decision: 'reject', expected_version: 0 },
        { Cookie: cookie },
      );
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe('STATE_CONFLICT');
      expect(stale.body.details[0].current).toMatchObject({
        decision: 'accept',
        version: 1,
        approver: 'Val Reviewer',
      });
      const ok = await put(
        url(run, 'c1'),
        { decision: 'unknown', expected_version: 1 },
        { Cookie: cookie },
      ).expect(200);
      expect(ok.body).toMatchObject({ decision: 'unknown', version: 2 });
    });

    it('409 when the run is not in review; 404 unknown candidate / run; 409 run without draft; 400 bad id', async () => {
      const done = await newRun(1, 'approved');
      expect(
        (
          await put(
            url(done, 'c1'),
            { decision: 'accept', expected_version: 0 },
            { Cookie: cookie },
          )
        ).status,
      ).toBe(409);
      const run = await newRun();
      expect(
        (
          await put(
            url(run, 'nope'),
            { decision: 'accept', expected_version: 0 },
            { Cookie: cookie },
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await put(
            url(randomUUID(), 'c1'),
            { decision: 'accept', expected_version: 0 },
            { Cookie: cookie },
          )
        ).status,
      ).toBe(404);
      const nodraft = await seedRun(pool, storage, sourceId, {
        status: 'review',
      });
      expect((await get(`/internal/runs/${nodraft}/values`)).status).toBe(409);
      expect(
        (
          await put(
            url('bad', 'c1'),
            { decision: 'accept', expected_version: 0 },
            { Cookie: cookie },
          )
        ).status,
      ).toBe(400);
      expect((await get(`/internal/runs/${randomUUID()}/values`)).status).toBe(
        404,
      );
      expect((await get(`/internal/runs/${run}/values`, {})).status).toBe(401);
    });

    it('the last decision moves the run: approved with ≥1 accept, rejected otherwise', async () => {
      const a = await newRun(2);
      await put(
        url(a, 'c1'),
        { decision: 'accept', expected_version: 0 },
        { Cookie: cookie },
      ).expect(200);
      expect(
        (
          await pool.query('SELECT status FROM extraction_runs WHERE id=$1', [
            a,
          ])
        ).rows[0].status,
      ).toBe('review');
      await put(
        url(a, 'c2'),
        { decision: 'reject', expected_version: 0 },
        { Cookie: cookie },
      ).expect(200);
      expect(
        (
          await pool.query('SELECT status FROM extraction_runs WHERE id=$1', [
            a,
          ])
        ).rows[0].status,
      ).toBe('approved');
      const r = await newRun(2);
      await put(
        url(r, 'c1'),
        { decision: 'reject', expected_version: 0 },
        { Cookie: cookie },
      ).expect(200);
      await put(
        url(r, 'c2'),
        { decision: 'unknown', expected_version: 0 },
        { Cookie: cookie },
      ).expect(200);
      expect(
        (
          await pool.query('SELECT status FROM extraction_runs WHERE id=$1', [
            r,
          ])
        ).rows[0].status,
      ).toBe('rejected');
    });

    it('service actor must name the approver; ai needs non-empty checks', async () => {
      const run = await newRun();
      expect(
        (await put(url(run, 'c1'), { decision: 'accept', expected_version: 0 }))
          .status,
      ).toBe(400);
      expect(
        (
          await put(url(run, 'c1'), {
            decision: 'accept',
            expected_version: 0,
            approver: 'agent-x',
            approver_type: 'ai',
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await put(url(run, 'c1'), {
            decision: 'accept',
            expected_version: 0,
            approver: 'agent-x',
            approver_type: 'ai',
            checks: [],
          })
        ).status,
      ).toBe(400);
      const ok = await put(url(run, 'c1'), {
        decision: 'accept',
        expected_version: 0,
        approver: 'agent-x',
        approver_type: 'ai',
        checks: ['compared with source row'],
      }).expect(200);
      expect(ok.body).toMatchObject({
        approver: 'agent-x',
        approver_type: 'ai',
        checks: ['compared with source row'],
      });
      const h = await put(url(run, 'c2'), {
        decision: 'reject',
        expected_version: 0,
        approver: 'Pat',
        approver_type: 'human',
      }).expect(200);
      expect(h.body.checks).toEqual(['evidence reviewed']);
    });
  },
);
