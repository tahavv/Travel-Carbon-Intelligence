import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminLogin,
  cleanupAdmins,
  cand,
  cleanupTitle,
  createReviewApp,
  csvSource,
  memoryStorage,
  seedRun,
} from './helpers.js';

const TOKEN = 'test-internal-token';

describe.skipIf(!process.env.DATABASE_URL)(
  'runs (/internal/extractions, /internal/runs)',
  () => {
    let app: INestApplication;
    let pool: pg.Pool;
    const key = `run-${randomUUID().slice(0, 8)}`;
    const tok = { 'x-internal-token': TOKEN };
    const get = (u: string, h: Record<string, string> = tok) =>
      request(app.getHttpServer()).get(u).set(h);
    const post = (u: string, b: object = {}, h: Record<string, string> = tok) =>
      request(app.getHttpServer()).post(u).set(h).send(b);
    let sourceId: string;
    const storage = memoryStorage();

    beforeAll(async () => {
      process.env.INTERNAL_API_TOKEN = TOKEN;
      process.env.EXTRACTION_MODELS = 'stub-model,stub-model-b';
      process.env.EXTRACTION_PROMPT_VERSIONS = 'v1,v2';
      pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      await pool.query('DELETE FROM pipeline_settings');
      ({ app } = await createReviewApp(storage));
      sourceId = (await post('/internal/sources', csvSource(key))).body.id;
    });
    afterAll(async () => {
      await cleanupTitle(pool, key);
      await cleanupAdmins(pool);
      await pool.query('DELETE FROM pipeline_settings');
      await pool.query(
        "DELETE FROM worker_heartbeats WHERE worker_id LIKE 't003-%'",
      );
      await pool.end();
      await app.close();
    });

    describe('start', () => {
      it('stores the settings snapshot from defaults and from allowed overrides', async () => {
        const d = await post('/internal/extractions', {
          source_document_id: sourceId,
        }).expect(202);
        expect(d.body.settings).toEqual({
          model: 'stub-model',
          prompt_version: 'v1',
          ocr_enabled: false,
        });
        const o = await post('/internal/extractions', {
          source_document_id: sourceId,
          settings: {
            model: 'stub-model-b',
            prompt_version: 'v2',
            ocr_enabled: true,
          },
        }).expect(202);
        expect(o.body.settings).toEqual({
          model: 'stub-model-b',
          prompt_version: 'v2',
          ocr_enabled: true,
        });
      });

      it('rejects a model or prompt not in the allow-lists and unknown fields', async () => {
        const r = await post('/internal/extractions', {
          source_document_id: sourceId,
          settings: { model: 'gpt-evil' },
        });
        expect(r.status).toBe(400);
        expect(JSON.stringify(r.body.details)).toContain('stub-model');
        expect(
          (
            await post('/internal/extractions', {
              source_document_id: sourceId,
              settings: { prompt_version: 'v9' },
            })
          ).status,
        ).toBe(400);
        expect(
          (
            await post('/internal/extractions', {
              source_document_id: sourceId,
              settings: { temperature: 1 },
            })
          ).status,
        ).toBe(400);
      });

      it('records created_by: admin name for a session, service for the token; audit run.start', async () => {
        const { cookie } = await adminLogin(app, pool, 'Starter');
        const a = await post(
          '/internal/extractions',
          { source_document_id: sourceId },
          { Cookie: cookie },
        ).expect(202);
        const s = await post('/internal/extractions', {
          source_document_id: sourceId,
        }).expect(202);
        expect(a.body.created_by).toBe('Starter');
        expect(s.body.created_by).toBe('service');
        const au = await pool.query(
          "SELECT actor FROM admin_audit_log WHERE action='run.start' AND object_id=$1",
          [a.body.id],
        );
        expect(au.rows).toEqual([{ actor: 'Starter' }]);
        await pool.query(
          "DELETE FROM admin_audit_log WHERE action='run.start' AND object_id IN ($1,$2)",
          [a.body.id, s.body.id],
        );
      });

      it('404 unknown source, 409 rejected licence', async () => {
        await post('/internal/extractions', {
          source_document_id: randomUUID(),
        }).expect(404);
        const rej = (
          await post(
            '/internal/sources',
            csvSource(key, 'rej', { license_review_status: 'rejected' }),
          )
        ).body.id;
        expect(
          (await post('/internal/extractions', { source_document_id: rej }))
            .status,
        ).toBe(409);
      });
    });

    describe('list', () => {
      it('filters by status and source; 400 for bad status / source id', async () => {
        const all = await get(`/internal/runs?source_id=${sourceId}`).expect(
          200,
        );
        expect(all.body.items.length).toBeGreaterThanOrEqual(2);
        expect(all.body.items[0]).toEqual(
          expect.objectContaining({
            status: 'queued',
            queued_for_s: expect.any(Number),
            source_title: key,
          }),
        );
        expect(
          all.body.items.every(
            (r: { source_document_id: string }) =>
              r.source_document_id === sourceId,
          ),
        ).toBe(true);
        expect(
          (
            await get(
              `/internal/runs?status=failed&source_id=${sourceId}`,
            ).expect(200)
          ).body.items,
        ).toEqual([]);
        expect((await get('/internal/runs?status=bogus')).status).toBe(400);
        expect((await get('/internal/runs?source_id=nope')).status).toBe(400);
        expect((await get('/internal/runs', {})).status).toBe(401);
      });

      it('paginates with a cursor without repeating runs', async () => {
        const p1 = await get(
          `/internal/runs?source_id=${sourceId}&limit=1`,
        ).expect(200);
        expect(p1.body.next_cursor).toBeTruthy();
        const p2 = await get(
          `/internal/runs?source_id=${sourceId}&limit=1&cursor=${p1.body.next_cursor}`,
        ).expect(200);
        expect(p2.body.items[0].id).not.toBe(p1.body.items[0].id);
      });

      it('worker.available false with no recent heartbeat, true with one under 30 s old', async () => {
        await pool.query('DELETE FROM worker_heartbeats');
        expect(
          (await get('/internal/runs?limit=1')).body.worker.available,
        ).toBe(false);
        await pool.query(
          "INSERT INTO worker_heartbeats (worker_id) VALUES ('t003-old')",
        );
        await pool.query(
          "UPDATE worker_heartbeats SET seen_at = now() - interval '60 seconds'",
        );
        expect(
          (await get('/internal/runs?limit=1')).body.worker.available,
        ).toBe(false);
        await pool.query(
          "UPDATE worker_heartbeats SET seen_at = now() - interval '5 seconds'",
        );
        const w = (await get('/internal/runs?limit=1')).body.worker;
        expect(w.available).toBe(true);
        expect(w.last_seen_at).toBeTruthy();
      });
    });

    describe('detail, logs, llm bodies', () => {
      let failed: string;
      beforeAll(async () => {
        failed = await seedRun(pool, storage, sourceId, { status: 'failed' });
        await pool.query(
          `INSERT INTO extraction_run_stages (run_id, stage, status, started_at, ended_at, details) VALUES
           ($1,'upload','succeeded', now() - interval '3 s', now() - interval '2 s','{}'),
           ($1,'parse','succeeded', now() - interval '2 s', now() - interval '1 s','{"blocks":5}')`,
          [failed],
        );
        await pool.query(
          "INSERT INTO extraction_run_stages (run_id, stage, status, started_at, ended_at, details) VALUES ($1,'extract','failed', now(), now(), $2)",
          [
            failed,
            JSON.stringify({
              error: 'boom',
              calls: [
                {
                  n: 1,
                  request_key: `x/${failed}/1-req.json`,
                  response_key: `x/${failed}/1-res.json`,
                  ms: 5,
                },
              ],
            }),
          ],
        );
        await pool.query(
          "UPDATE extraction_runs SET error_summary = 'boom' WHERE id = $1",
          [failed],
        );
        storage.objects.set(
          `x/${failed}/1-req.json`,
          Buffer.from(
            JSON.stringify({
              system: 'sys',
              user: 'u '.repeat(50),
              headers: { Authorization: 'Bearer abc.def' },
              note: 'key sk-abcdefghij1234',
            }),
          ),
        );
        storage.objects.set(
          `x/${failed}/1-res.json`,
          Buffer.from(`not json but token ${TOKEN}`),
        );
        for (let i = 1; i <= 7; i++)
          await pool.query(
            "INSERT INTO extraction_run_logs (run_id, stage, level, message) VALUES ($1,$2,'info',$3)",
            [
              failed,
              i < 4 ? 'parse' : 'extract',
              i === 7 ? 'x-api-key: SECRETKEY123 leaked' : `line ${i}`,
            ],
          );
      });

      it('detail lists 7 stages; after a failure later stages are skipped', async () => {
        const d = (await get(`/internal/runs/${failed}`)).body;
        expect(d.stages.map((s: { stage: string }) => s.stage)).toEqual([
          'upload',
          'parse',
          'extract',
          'validate',
          'draft',
          'review',
          'publish',
        ]);
        const by = Object.fromEntries(
          d.stages.map((s: { stage: string; status: string }) => [
            s.stage,
            s.status,
          ]),
        );
        expect(by).toEqual({
          upload: 'succeeded',
          parse: 'succeeded',
          extract: 'failed',
          validate: 'skipped',
          draft: 'skipped',
          review: 'skipped',
          publish: 'skipped',
        });
        expect(d.stages[1].duration_ms).toBeGreaterThan(0);
        // timestamps survive redaction as ISO strings (not {})
        expect(typeof d.stages[1].started_at).toBe('string');
        expect(typeof d.created_at).toBe('string');
        expect(d.stages[2].details.error).toBe('boom');
        expect(d.source).toMatchObject({
          title: key,
          license_review_status: 'pending',
        });
        expect(d).toMatchObject({
          status: 'failed',
          error_summary: 'boom',
          cancel_requested: false,
          settings: { model: 'stub-model' },
        });
      });

      it('a queued run shows every stage waiting; review derives counts from decisions', async () => {
        const q = (
          await post('/internal/extractions', { source_document_id: sourceId })
        ).body.id;
        expect(
          (await get(`/internal/runs/${q}`)).body.stages.every(
            (s: { status: string }) => s.status === 'waiting',
          ),
        ).toBe(true);
        const rv = await seedRun(pool, storage, sourceId, {
          status: 'review',
          candidates: [cand('a'), cand('b')],
        });
        await pool.query(
          "INSERT INTO value_decisions (run_id, candidate_id, decision, approver, approver_type, checks) VALUES ($1,'a','accept','h','human','{x}')",
          [rv],
        );
        const st = (await get(`/internal/runs/${rv}`)).body.stages.find(
          (s: { stage: string }) => s.stage === 'review',
        );
        expect(st).toMatchObject({
          status: 'running',
          details: { total: 2, decided: 1, accepted: 1 },
        });
      });

      it('logs: only newer seq, limit <= 500, stage filter, redacted', async () => {
        const all = (await get(`/internal/runs/${failed}/logs`)).body;
        expect(all.items).toHaveLength(7);
        expect(all.last_seq).toBe(all.items[6].seq);
        const after = (
          await get(`/internal/runs/${failed}/logs?after=${all.items[4].seq}`)
        ).body;
        expect(after.items).toHaveLength(2);
        expect(JSON.stringify(all)).not.toContain('SECRETKEY123');
        expect(
          (await get(`/internal/runs/${failed}/logs?stage=parse`)).body.items,
        ).toHaveLength(3);
        expect(
          (await get(`/internal/runs/${failed}/logs?limit=3`)).body.items,
        ).toHaveLength(3);
        expect(
          (await get(`/internal/runs/${failed}/logs?limit=501`)).status,
        ).toBe(400);
        expect(
          (await get(`/internal/runs/${failed}/logs?after=x`)).status,
        ).toBe(400);
        expect(
          (await get(`/internal/runs/${failed}/logs?stage=nope`)).status,
        ).toBe(400);
        expect((await get(`/internal/runs/${randomUUID()}/logs`)).status).toBe(
          404,
        );
        expect(
          (await get(`/internal/runs/${failed}/logs?after=99999999999`)).body,
        ).toMatchObject({ items: [], last_seq: 99999999999 });
      });

      it('llm bodies are redacted and paged; 404 / 400 paths', async () => {
        const full = (await get(`/internal/runs/${failed}/llm/1/request`)).body;
        expect(full.body).toContain('"system": "sys"');
        expect(full.body).not.toMatch(/abc\.def|sk-abcdefghij1234/);
        expect(full.next_offset).toBeNull();
        const p1 = (
          await get(`/internal/runs/${failed}/llm/1/request?limit=40`)
        ).body;
        expect(p1.body).toHaveLength(40);
        expect(p1.next_offset).toBe(40);
        const p2 = (
          await get(`/internal/runs/${failed}/llm/1/request?offset=40&limit=40`)
        ).body;
        expect(p1.body + p2.body).toBe(full.body.slice(0, 80));
        const res = (await get(`/internal/runs/${failed}/llm/1/response`)).body;
        expect(res.body).not.toContain(TOKEN);
        expect(
          (await get(`/internal/runs/${failed}/llm/9/request`)).status,
        ).toBe(404);
        expect((await get(`/internal/runs/${failed}/llm/1/other`)).status).toBe(
          400,
        );
        expect(
          (await get(`/internal/runs/${failed}/llm/x/request`)).status,
        ).toBe(400);
        expect(
          (await get(`/internal/runs/${randomUUID()}/llm/1/request`)).status,
        ).toBe(404);
        expect((await get('/internal/runs/not-a-uuid')).status).toBe(400);
        expect((await get(`/internal/runs/${randomUUID()}`)).status).toBe(404);
      });
    });

    describe('cancel, retry, rerun, compare', () => {
      const audit = async (action: string, id: string) =>
        (
          await pool.query(
            'SELECT actor FROM admin_audit_log WHERE action=$1 AND object_id=$2',
            [action, id],
          )
        ).rowCount;

      it('cancel: queued -> cancelled; running -> cancel_requested; terminal -> 409', async () => {
        const { cookie } = await adminLogin(app, pool, 'Canceller');
        const q = (
          await post('/internal/extractions', { source_document_id: sourceId })
        ).body.id;
        const c = await post(
          `/internal/runs/${q}/cancel`,
          {},
          { Cookie: cookie },
        ).expect(200);
        expect(c.body).toEqual({ id: q, status: 'cancelled' });
        expect(await audit('run.cancel', q)).toBe(1);
        const run = await seedRun(pool, storage, sourceId, {
          status: 'running',
        });
        const r = await post(`/internal/runs/${run}/cancel`).expect(200);
        expect(r.body).toEqual({
          id: run,
          status: 'running',
          cancel_requested: true,
        });
        expect((await post(`/internal/runs/${q}/cancel`)).status).toBe(409);
        const rev = await seedRun(pool, storage, sourceId, {
          status: 'review',
        });
        expect((await post(`/internal/runs/${rev}/cancel`)).status).toBe(409);
        expect(
          (await post(`/internal/runs/${randomUUID()}/cancel`)).status,
        ).toBe(404);
      });

      it('retry only from failed/cancelled, same settings, parent link', async () => {
        const settings = {
          model: 'stub-model-b',
          prompt_version: 'v2',
          ocr_enabled: true,
        };
        const f = await seedRun(pool, storage, sourceId, {
          status: 'failed',
          settings,
        });
        const n = (await post(`/internal/runs/${f}/retry`).expect(202)).body;
        expect(n).toMatchObject({
          status: 'queued',
          parent_run_id: f,
          settings,
        });
        expect(await audit('run.retry', n.id)).toBe(1);
        const rev = await seedRun(pool, storage, sourceId, {
          status: 'review',
        });
        expect((await post(`/internal/runs/${rev}/retry`)).status).toBe(409);
        expect((await post(`/internal/runs/${n.id}/retry`)).status).toBe(409);
      });

      it('rerun validates settings (400), keeps unspecified ones, links parent; refuses queued', async () => {
        const rev = await seedRun(pool, storage, sourceId, {
          status: 'review',
        });
        const n = (
          await post(`/internal/runs/${rev}/rerun`, {
            settings: { prompt_version: 'v2' },
          }).expect(202)
        ).body;
        expect(n).toMatchObject({
          parent_run_id: rev,
          settings: {
            model: 'stub-model',
            prompt_version: 'v2',
            ocr_enabled: false,
          },
        });
        expect(await audit('run.rerun', n.id)).toBe(1);
        expect(
          (
            await post(`/internal/runs/${rev}/rerun`, {
              settings: { model: 'evil' },
            })
          ).status,
        ).toBe(400);
        expect((await post(`/internal/runs/${rev}/rerun`, {})).status).toBe(
          400,
        );
        expect(
          (await post(`/internal/runs/${n.id}/rerun`, { settings: {} })).status,
        ).toBe(409);
      });

      it('compare matches by kind/meaning/unit/conditions; different sources -> 400', async () => {
        const a = await seedRun(pool, storage, sourceId, {
          candidates: [
            cand('a1', { meaning: 'm1', value: 1 }),
            cand('a2', { meaning: 'm2', value: 2 }),
          ],
        });
        const b = await seedRun(pool, storage, sourceId, {
          candidates: [
            cand('b1', { meaning: 'm1', value: 1 }),
            cand('b2', { meaning: 'm2', value: 3 }),
            cand('b3', { meaning: 'm3' }),
          ],
        });
        const rows = (
          await get(`/internal/runs/compare?a=${a}&b=${b}`).expect(200)
        ).body.rows;
        expect(rows).toHaveLength(3);
        expect(rows[0]).toMatchObject({
          candidate_id_a: 'a1',
          candidate_id_b: 'b1',
          same: true,
        });
        expect(rows[1]).toMatchObject({ value_a: 2, value_b: 3, same: false });
        expect(rows[2]).toMatchObject({
          candidate_id_a: null,
          candidate_id_b: 'b3',
          same: false,
        });
        const other = (await post('/internal/sources', csvSource(key, 'other')))
          .body.id;
        const c = await seedRun(pool, storage, other, {
          candidates: [cand('c1')],
        });
        expect((await get(`/internal/runs/compare?a=${a}&b=${c}`)).status).toBe(
          400,
        );
        expect((await get(`/internal/runs/compare?a=${a}`)).status).toBe(400);
        expect(
          (await get(`/internal/runs/compare?a=${a}&b=${randomUUID()}`)).status,
        ).toBe(404);
        const nodraft = await seedRun(pool, storage, sourceId, {});
        expect(
          (await get(`/internal/runs/compare?a=${a}&b=${nodraft}`)).status,
        ).toBe(409);
      });
    });
  },
);
