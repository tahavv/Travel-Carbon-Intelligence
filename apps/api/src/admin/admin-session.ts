import {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type BinaryLike,
} from 'node:crypto';
import type pg from 'pg';

export const SESSION_COOKIE = 'tcx_admin';
export const SESSION_TTL_S = 12 * 3600;
const N = 16384;
const R = 8;
const P = 1;

const derive = (
  pw: string,
  salt: BinaryLike,
  n: number,
  r: number,
  p: number,
) =>
  new Promise<Buffer>((res, rej) =>
    scrypt(pw, salt, 64, { N: n, r, p }, (e, k) => (e ? rej(e) : res(k))),
  );

// Format: scrypt$N$r$p$salt$hash (base64 salt and hash).
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await derive(pw, salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${h.toString('base64')}`;
}

export async function verifyPassword(
  pw: string,
  stored: string,
): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = await derive(pw, Buffer.from(salt!, 'base64'), +n!, +r!, +p!);
  return got.length === want.length && timingSafeEqual(got, want);
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export interface AdminIdentity {
  id: string;
  email: string;
  display_name: string;
}

// Only the SHA-256 of the token is stored; the raw token lives in the cookie alone.
export async function createSession(
  pool: pg.Pool,
  adminId: string,
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await pool.query(
    `INSERT INTO admin_sessions (token_hash, admin_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [sha(token), adminId, SESSION_TTL_S],
  );
  return token;
}

export async function findSession(
  pool: pg.Pool,
  token: string,
): Promise<AdminIdentity | null> {
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.display_name FROM admin_sessions s JOIN admin_users u ON u.id = s.admin_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.disabled_at IS NULL`,
    [sha(token)],
  );
  return rows[0] ?? null;
}

export async function endSession(pool: pg.Pool, token: string): Promise<void> {
  await pool.query('DELETE FROM admin_sessions WHERE token_hash = $1', [
    sha(token),
  ]);
}

export function readCookie(header: string | undefined, name: string) {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name)
      return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}
