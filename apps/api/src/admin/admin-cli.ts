import '../common/load-env.js';
import { createInterface } from 'node:readline';
import pg from 'pg';
import { hashPassword } from './admin-session.js';

// pnpm --filter @travel-emissions/api run admin -- create --email you@example.test --name "Your Name"
// pnpm --filter @travel-emissions/api run admin -- disable --email you@example.test
// The password is read from stdin (not echoed on a terminal) and never stored in clear.
// pnpm forwards a literal `--`; drop it.
const args = process.argv.slice(2).filter((a) => a !== '--');
const arg = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

function readPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, terminal: false });
    return new Promise((resolve) =>
      rl.once('line', (l) => (rl.close(), resolve(l))),
    );
  }
  process.stdout.write('Password (min 12 chars, not shown): ');
  process.stdin.setRawMode(true);
  return new Promise((resolve) => {
    let buf = '';
    process.stdin.on('data', function onData(d: Buffer) {
      for (const ch of d.toString()) {
        if (ch === '\r' || ch === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.off('data', onData);
          process.stdin.pause();
          process.stdout.write('\n');
          return resolve(buf);
        }
        if (ch === '\u0003') process.exit(130);
        if (ch === '\u007f') buf = buf.slice(0, -1);
        else buf += ch;
      }
    });
  });
}

const [cmd] = args;
const email = arg('email')?.trim().toLowerCase();
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  if (cmd === 'create' && email && arg('name')) {
    const pw = await readPassword();
    if (pw.length < 12)
      throw new Error('Password must be at least 12 characters');
    await pool.query(
      'INSERT INTO admin_users (email, display_name, password_hash) VALUES ($1,$2,$3)',
      [email, arg('name'), await hashPassword(pw)],
    );
    console.log(`admin ${email} created`);
  } else if (cmd === 'disable' && email) {
    const r = await pool.query(
      'UPDATE admin_users SET disabled_at = now() WHERE email = $1 AND disabled_at IS NULL RETURNING id',
      [email],
    );
    if (r.rowCount)
      await pool.query('DELETE FROM admin_sessions WHERE admin_id = $1', [
        r.rows[0].id,
      ]);
    console.log(`disabled ${r.rowCount} admin(s), sessions revoked`);
  } else {
    console.error(
      'usage: admin create --email E --name N | admin disable --email E',
    );
    process.exitCode = 1;
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
