import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupAdmins, adminLogin, createReviewApp, TAG } from './helpers.js';
import { hashPassword } from '../src/admin/admin-session.js';

const TOKEN = 'test-internal-token';

describe.skipIf(!process.env.DATABASE_URL)(
  'admin auth and access guard',
  () => {
    let app: INestApplication;
    let pool: pg.Pool;
    const http = () => request(app.getHttpServer());
    const emails: string[] = [];

    beforeAll(async () => {
      process.env.INTERNAL_API_TOKEN = TOKEN;
      pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      ({ app } = await createReviewApp());
    });
    afterAll(async () => {
      await pool.query('DELETE FROM admin_audit_log WHERE actor LIKE $1', [
        `%-${TAG}@t003.test`,
      ]);
      await cleanupAdmins(pool);
      await pool.end();
      await app.close();
    });

    const mk = async (name: string, disabled = false) => {
      const email = `${name}-${TAG}@t003.test`;
      emails.push(email);
      await pool.query(
        'INSERT INTO admin_users (email, display_name, password_hash, disabled_at) VALUES ($1,$2,$3,$4)',
        [
          email,
          name,
          await hashPassword('correct horse battery'),
          disabled ? new Date() : null,
        ],
      );
      return email;
    };

    it('login sets an HttpOnly SameSite=Strict cookie, me works, audit row written', async () => {
      const email = await mk('ok-user');
      const res = await http().post('/admin/auth/login').send({
        email: email.toUpperCase(),
        password: 'correct horse battery',
      });
      expect(res.status).toBe(204);
      const c = (res.headers['set-cookie'] as unknown as string[])[0]!;
      expect(c).toMatch(/^tcx_admin=[\w-]{40,}/);
      expect(c).toMatch(/HttpOnly/);
      expect(c).toMatch(/SameSite=Strict/);
      expect(c).toMatch(/Path=\//);
      expect(c).toMatch(/Max-Age=43200/);
      const me = await http()
        .get('/admin/auth/me')
        .set('Cookie', c.split(';')[0]!);
      expect(me.status).toBe(200);
      expect(me.body).toMatchObject({ email, display_name: 'ok-user' });
      const a = await pool.query(
        "SELECT 1 FROM admin_audit_log WHERE action='admin.login' AND actor=$1",
        [email],
      );
      expect(a.rowCount).toBe(1);
      const stored = await pool.query('SELECT token_hash FROM admin_sessions');
      expect(stored.rows.map((r) => r.token_hash)).not.toContain(
        c.split(';')[0]!.split('=')[1],
      );
    });

    it('wrong password, unknown email and disabled admin give the identical 401', async () => {
      const dis = await mk('disabled-user', true);
      const ok = await mk('wrong-pw');
      const bodies = [];
      for (const b of [
        { email: ok, password: 'nope-nope-nope' },
        { email: `nobody-${TAG}@t003.test`, password: 'correct horse battery' },
        { email: dis, password: 'correct horse battery' },
      ]) {
        const r = await http().post('/admin/auth/login').send(b);
        expect(r.status).toBe(401);
        expect(r.headers['set-cookie']).toBeUndefined();
        bodies.push(r.body);
      }
      expect(bodies[1]).toEqual(bodies[0]);
      expect(bodies[2]).toEqual(bodies[0]);
      expect(bodies[0].code).toBe('UNAUTHORIZED');
    });

    it('rejects an invalid body with 400', async () => {
      expect(
        (await http().post('/admin/auth/login').send({ email: 'a' })).status,
      ).toBe(400);
    });

    it('the 11th attempt for one email is rate limited', async () => {
      const email = await mk('rate-user');
      for (let i = 0; i < 10; i++)
        expect(
          (
            await http()
              .post('/admin/auth/login')
              .send({ email, password: 'wrong-wrong-wrong' })
          ).status,
        ).toBe(401);
      const r = await http()
        .post('/admin/auth/login')
        .send({ email, password: 'wrong-wrong-wrong' });
      expect(r.status).toBe(429);
      expect(r.body.code).toBe('RATE_LIMITED');
    });

    it('logout ends the session; expired sessions give 401 on me', async () => {
      const { cookie } = await adminLogin(app, pool, 'Logout User');
      const lu = `logout-user-${TAG}@t003.test`;
      const out = await http().post('/admin/auth/logout').set('Cookie', cookie);
      expect(out.status).toBe(204);
      expect(out.headers['set-cookie']![0]).toMatch(/Max-Age=0/);
      expect(
        (await http().get('/admin/auth/me').set('Cookie', cookie)).status,
      ).toBe(401);

      const { cookie: c2 } = await adminLogin(app, pool, 'Logout User');
      await pool.query(
        "UPDATE admin_sessions SET expires_at = now() - interval '1 second' WHERE admin_id = (SELECT id FROM admin_users WHERE email=$1)",
        [lu],
      );
      expect(
        (await http().get('/admin/auth/me').set('Cookie', c2)).status,
      ).toBe(401);
      expect((await http().get('/admin/auth/me')).status).toBe(401);
    });

    it('a disabled admin loses access at once', async () => {
      const { cookie } = await adminLogin(app, pool, 'Soon Disabled');
      await pool.query(
        'UPDATE admin_users SET disabled_at = now() WHERE email = $1',
        [`soon-disabled-${TAG}@t003.test`],
      );
      expect(
        (await http().get('/internal/sources').set('Cookie', cookie)).status,
      ).toBe(401);
    });

    it('guard: token ok, cookie ok, neither 401, wrong token 401', async () => {
      const { cookie } = await adminLogin(app, pool, 'Guard User');
      expect(
        (await http().get('/internal/sources').set('x-internal-token', TOKEN))
          .status,
      ).toBe(200);
      expect(
        (await http().get('/internal/sources').set('Cookie', cookie)).status,
      ).toBe(200);
      const none = await http().get('/internal/sources');
      expect(none.status).toBe(401);
      expect(none.body.code).toBe('UNAUTHORIZED');
      expect(
        (await http().get('/internal/sources').set('x-internal-token', 'wrong'))
          .status,
      ).toBe(401);
    });
  },
);
