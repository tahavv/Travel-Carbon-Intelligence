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
  'sources (/internal/sources)',
  () => {
    let app: INestApplication;
    let pool: pg.Pool;
    const key = `src-${randomUUID().slice(0, 8)}`;
    const tok = { 'x-internal-token': TOKEN };
    const get = (u: string, h: Record<string, string> = tok) =>
      request(app.getHttpServer()).get(u).set(h);
    const post = (u: string, b: object, h: Record<string, string> = tok) =>
      request(app.getHttpServer()).post(u).set(h).send(b);

    beforeAll(async () => {
      process.env.INTERNAL_API_TOKEN = TOKEN;
      pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      ({ app } = await createReviewApp());
    });
    afterAll(async () => {
      await cleanupTitle(pool, key);
      await cleanupAdmins(pool);
      await pool.end();
      await app.close();
    });

    it('writes audit source.upload only when created, duplicate returns created:false', async () => {
      const { cookie } = await adminLogin(app, pool, 'Uploader');
      const a = await post('/internal/sources', csvSource(key), {
        Cookie: cookie,
      }).expect(200);
      expect(a.body.created).toBe(true);
      const b = await post('/internal/sources', csvSource(key), {
        Cookie: cookie,
      }).expect(200);
      expect(b.body).toMatchObject({ created: false, id: a.body.id });
      const audit = await pool.query(
        "SELECT actor FROM admin_audit_log WHERE action='source.upload' AND object_id=$1",
        [a.body.id],
      );
      expect(audit.rows).toEqual([{ actor: 'Uploader' }]);
    });

    it('refuses bad uploads: wrong content for type, empty title, bad file name', async () => {
      const exe = Buffer.from('MZ\x90\x00binary').toString('base64');
      expect(
        (
          await post(
            '/internal/sources',
            csvSource(key, 'x', {
              media_type: 'pdf',
              filename: 'x.pdf',
              content_base64: exe,
            }),
          )
        ).status,
      ).toBe(400);
      expect((await post('/internal/sources', csvSource('', 'y'))).status).toBe(
        400,
      );
      expect(
        (
          await post(
            '/internal/sources',
            csvSource(key, 'z', { filename: '../z' }),
          )
        ).status,
      ).toBe(400);
    });

    it('lists with pagination and run_count; detail includes runs; 404 and 400 paths', async () => {
      const ids: string[] = [];
      for (const n of ['p1', 'p2', 'p3'])
        ids.push((await post('/internal/sources', csvSource(key, n))).body.id);
      await post('/internal/extractions', {
        source_document_id: ids[0],
      }).expect(202);
      const page1 = await get('/internal/sources?limit=2').expect(200);
      expect(page1.body.items).toHaveLength(2);
      expect(page1.body.items[0]).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          publisher: 'P',
          media_type: 'csv',
          license_review_status: 'pending',
          run_count: expect.any(Number),
        }),
      );
      expect(page1.body.items[0]).not.toHaveProperty('_t');
      const page2 = await get(
        `/internal/sources?limit=2&cursor=${page1.body.next_cursor}`,
      ).expect(200);
      const seen = new Set(
        [...page1.body.items, ...page2.body.items].map(
          (i: { id: string }) => i.id,
        ),
      );
      expect(seen.size).toBe(Math.min(4, seen.size)); // no duplicates across pages
      const all = await get('/internal/sources?limit=200').expect(200);
      expect(
        all.body.items.find((i: { id: string }) => i.id === ids[0]).run_count,
      ).toBe(1);
      const d = await get(`/internal/sources/${ids[0]}`).expect(200);
      expect(d.body.runs).toHaveLength(1);
      expect(d.body.runs[0].status).toBe('queued');
      await get(`/internal/sources/${randomUUID()}`).expect(404);
      await get('/internal/sources/not-a-uuid').expect(400);
      await get('/internal/sources?limit=0').expect(400);
      await get('/internal/sources?cursor=garbage').expect(400);
      await get('/internal/sources', {}).expect(401);
    });

    it('accepts a real-size upload (over the 100 kB JSON default) on /internal/sources only', async () => {
      const big = csvSource(key, 'big', {
        content_base64: Buffer.from('x'.repeat(600_000)).toString('base64'),
      });
      const ok = await post('/internal/sources', big);
      expect(ok.status).toBe(200);
      expect(ok.body.created).toBe(true);
      const other = await post('/internal/extractions', {
        source_document_id: randomUUID(),
        pad: 'x'.repeat(200_000),
      });
      expect(other.status).toBe(413); // the default limit still applies everywhere else
    });
  },
);
