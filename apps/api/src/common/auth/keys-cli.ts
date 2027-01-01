import '../load-env.js';
import pg from 'pg';
import { newKey } from './api-key.js';

// pnpm --filter @travel-emissions/api keys create <client-name> [rate-limit-per-min]
// pnpm --filter @travel-emissions/api keys revoke <key-prefix>
// The key is printed once and never stored.
const [cmd, arg, limit] = process.argv.slice(2);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  if (cmd === 'create' && arg) {
    const c = await pool.query(
      `INSERT INTO api_clients (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [arg],
    );
    const k = newKey();
    await pool.query(
      'INSERT INTO api_keys (client_id, key_prefix, key_hash, rate_limit_per_min) VALUES ($1,$2,$3,$4)',
      [c.rows[0].id, k.prefix, k.hash, limit ? Number(limit) : null],
    );
    console.log(`client ${arg}, key (shown once): ${k.key}`);
  } else if (cmd === 'revoke' && arg) {
    const r = await pool.query(
      'UPDATE api_keys SET revoked_at = now() WHERE key_prefix = $1 AND revoked_at IS NULL',
      [arg],
    );
    console.log(`revoked ${r.rowCount} key(s)`);
  } else {
    console.error(
      'usage: keys create <client> [limit/min] | keys revoke <prefix>',
    );
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
