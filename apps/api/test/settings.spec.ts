import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanupAdmins,
  adminLogin,
  cleanupTitle,
  createReviewApp,
  csvSource,
} from './helpers.js';

const TOKEN = 'test-internal-token';

describe.skipIf(!process.env.DATABASE_URL)(
  'settings and audit (/internal/settings, /internal/audit)',
  () => {
    let app: INestApplication;
    let pool: pg.Pool;
    const key = `set-${randomUUID().slice(0, 8)}`;
    const tok = { 'x-internal-token': TOKEN };
    const http = () => request(app.getHttpServer());
    let cookie: string;

    beforeAll(async () => {
      process.env.INTERNAL_API_TOKEN = TOKEN;
      process.env.EXTRACTION_MODELS = 'stub-model,stub-model-b';
      process.env.EXTRACTION_PROMPT_VERSIONS = 'v1,v2';
      pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      await pool.query('DELETE FROM pipeline_settings');
      await pool.query(
        "DELETE FROM admin_audit_log WHERE action = 'setting.change'",
      );
      ({ app } = await createReviewApp());
      cookie = (await adminLogin(app, pool, 'Settings Admin')).cookie;
    });
    afterAll(async () => {
      await cleanupTitle(pool, key);
      await pool.query('DELETE FROM pipeline_settings');
      await pool.query(
        "DELETE FROM admin_audit_log WHERE action = 'setting.change'",
      );
      await cleanupAdmins(pool);
      await pool.end();
      await app.close();
    });

    it('GET returns defaults and the allowed lists', async () => {
      const r = await http().get('/internal/settings').set(tok).expect(200);
      expect(r.body).toEqual({
        values: {
          default_model: 'stub-model',
          default_prompt_version: 'v1',
          ocr_enabled: false,
          max_parallel_runs: 1,
        },
        allowed: {
          models: ['stub-model', 'stub-model-b'],
          prompt_versions: ['v1', 'v2'],
          max_parallel_runs: { min: 1, max: 16 },
        },
      });
      await http().get('/internal/settings').expect(401);
    });

    it('PATCH updates a subset, one audit row per changed key with old/new, none for no-ops', async () => {
      const r = await http()
        .patch('/internal/settings')
        .set('Cookie', cookie)
        .send({
          default_prompt_version: 'v2',
          ocr_enabled: true,
          default_model: 'stub-model',
        })
        .expect(200);
      expect(r.body.values).toMatchObject({
        default_prompt_version: 'v2',
        ocr_enabled: true,
        default_model: 'stub-model',
        max_parallel_runs: 1,
      });
      const a = await pool.query(
        "SELECT actor, object_id, details FROM admin_audit_log WHERE action='setting.change' ORDER BY object_id",
      );
      expect(a.rows).toEqual([
        {
          actor: 'Settings Admin',
          object_id: 'default_prompt_version',
          details: { old: 'v1', new: 'v2' },
        },
        {
          actor: 'Settings Admin',
          object_id: 'ocr_enabled',
          details: { old: false, new: true },
        },
      ]);
    });

    it('invalid values → 400 listing allowed values; nothing changes', async () => {
      const bad = await http()
        .patch('/internal/settings')
        .set(tok)
        .send({ default_model: 'gpt-evil', ocr_enabled: false });
      expect(bad.status).toBe(400);
      expect(JSON.stringify(bad.body.details)).toContain('stub-model-b');
      expect(
        (await http().get('/internal/settings').set(tok)).body.values
          .ocr_enabled,
      ).toBe(true);
      for (const b of [
        { max_parallel_runs: 0 },
        { max_parallel_runs: 17 },
        { max_parallel_runs: 1.5 },
        { ocr_enabled: 'yes' },
        { default_prompt_version: 'v9' },
        { nonsense: 1 },
      ])
        expect(
          (await http().patch('/internal/settings').set(tok).send(b)).status,
        ).toBe(400);
      expect(
        (await http().patch('/internal/settings').send({ ocr_enabled: false }))
          .status,
      ).toBe(401);
    });

    it('an existing run keeps its settings snapshot after PATCH; new runs use the new value', async () => {
      const src = (
        await http().post('/internal/sources').set(tok).send(csvSource(key))
      ).body.id;
      const before = (
        await http()
          .post('/internal/extractions')
          .set(tok)
          .send({ source_document_id: src })
      ).body;
      expect(before.settings.prompt_version).toBe('v2');
      await http()
        .patch('/internal/settings')
        .set(tok)
        .send({ default_prompt_version: 'v1', max_parallel_runs: 3 })
        .expect(200);
      const got = (
        await http().get(`/internal/extractions/${before.id}`).set(tok)
      ).body;
      expect(got.settings).toEqual(before.settings);
      const after = (
        await http()
          .post('/internal/extractions')
          .set(tok)
          .send({ source_document_id: src })
      ).body;
      expect(after.settings.prompt_version).toBe('v1');
      expect(
        (
          await pool.query(
            "SELECT value FROM pipeline_settings WHERE key='max_parallel_runs'",
          )
        ).rows[0].value,
      ).toBe(3);
    });

    it('GET /internal/audit filters by action/object and paginates', async () => {
      const all = (
        await http()
          .get('/internal/audit?action=setting.change')
          .set(tok)
          .expect(200)
      ).body;
      expect(all.items.length).toBeGreaterThanOrEqual(4);
      expect(
        all.items.every(
          (i: { action: string }) => i.action === 'setting.change',
        ),
      ).toBe(true);
      const one = (
        await http()
          .get(
            '/internal/audit?action=setting.change&object_type=setting&object_id=ocr_enabled',
          )
          .set(tok)
      ).body;
      expect(
        one.items.every(
          (i: { object_id: string }) => i.object_id === 'ocr_enabled',
        ),
      ).toBe(true);
      const p1 = (await http().get('/internal/audit?limit=2').set(tok)).body;
      expect(p1.items).toHaveLength(2);
      expect(p1.next_cursor).toBeTruthy();
      const p2 = (
        await http()
          .get(`/internal/audit?limit=2&cursor=${p1.next_cursor}`)
          .set(tok)
      ).body;
      expect(p2.items.map((i: { id: string }) => i.id)).not.toEqual(
        expect.arrayContaining(p1.items.map((i: { id: string }) => i.id)),
      );
      expect(
        (await http().get('/internal/audit?action=bogus').set(tok)).status,
      ).toBe(400);
      expect((await http().get('/internal/audit')).status).toBe(401);
    });
  },
);
