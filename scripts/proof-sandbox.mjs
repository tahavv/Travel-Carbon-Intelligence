/* global process, console, fetch, setTimeout, URL */
// Real-process proof for specs/002-api-sandbox-auth. Needs: pnpm build, DATABASE_URL (migrated).
// Starts apps/api/dist/main.js in several modes and records real HTTP/exit results.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import pg from '../apps/api/node_modules/pg/lib/index.js';

const OUT = new URL(
  '../specs/002-api-sandbox-auth/proofs/run.log',
  import.meta.url,
);
const lines = [];
const log = (s) => (console.log(s), lines.push(s));
const TOKEN = 'proof-internal-token-0123456789abcdef-xyz';
const base = {
  ...process.env,
  INTERNAL_API_TOKEN: TOKEN,
  API_AUTH: 'on',
  LOG_REQUESTS: 'off',
};
delete base.DEV_API_KEY;
delete base.DEV_INTERNAL_TOKEN;
delete base.API_DOCS;

const start = (env, port) => {
  const p = spawn(process.execPath, ['apps/api/dist/main.js'], {
    env: { ...base, PORT: String(port), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  return { p, out: () => out };
};
const up = async (port) => {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://localhost:${port}/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not start');
};
const cfgOf = (html) => {
  const a = html.indexOf("createApiReference('#app', ") + 27;
  const t = html.slice(a, html.indexOf('</script>', a));
  return JSON.parse(t.slice(0, t.lastIndexOf('}') + 1));
};
const get = async (port, path, headers = {}) => {
  const r = await fetch(`http://localhost:${port}${path}`, { headers });
  return { status: r.status, text: await r.text() };
};
const calc = {
  items: [
    {
      id: 'a',
      type: 'flight',
      methodology: { id: 'defra', version: '2026' },
      legs: [{ origin: 'AAA', destination: 'BBB' }],
      passengers: 1,
    },
  ],
};
const post = async (port, key) => {
  const r = await fetch(`http://localhost:${port}/v1/calculations`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      referer: `http://localhost:${port}/docs`,
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(calc),
  });
  return { status: r.status, text: await r.text() };
};

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const key = 'tci_' + randomBytes(24).toString('hex');
const name = 'proof-' + randomBytes(3).toString('hex');
const c = await pool.query(
  'INSERT INTO api_clients (name) VALUES ($1) RETURNING id',
  [name],
);
await pool.query(
  'INSERT INTO api_keys (client_id, key_prefix, key_hash, rate_limit_per_min) VALUES ($1,$2,$3,2)',
  [
    c.rows[0].id,
    key.slice(0, 8),
    createHash('sha256').update(key).digest('hex'),
  ],
);
let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '  -- ' + detail : ''}`);
};

log('# US1: production, API_DOCS=on');
let s = start({ NODE_ENV: 'production', API_DOCS: 'on' }, 3902);
try {
  await up(3902);
  const doc = JSON.parse((await get(3902, '/openapi.json')).text);
  const paths = Object.keys(doc.paths);
  check(
    'US1-1 openapi.json has no /internal path',
    !paths.some((p) => p.startsWith('/internal')),
    `${paths.length} paths: ${paths.join(' ')}`,
  );
  const docs = await get(3902, '/docs');
  check('US1-1 /docs served', docs.status === 200);
  const none = await post(3902);
  check(
    'US1-2 reference call without key => 401 UNAUTHORIZED',
    none.status === 401 && none.text.includes('UNAUTHORIZED'),
    none.text,
  );
  const internal = await fetch('http://localhost:3902/internal/metrics');
  check(
    'edge internal path from reference => 401 like any client',
    internal.status === 401,
    `status ${internal.status}`,
  );
  const ok = await post(3902, key);
  check(
    'US1-3 valid key => 200 processed',
    ok.status === 200,
    ok.text.slice(0, 120),
  );
  const rec = await pool.query(
    'SELECT count(*)::int n FROM calculation_records WHERE client_id = $1',
    [c.rows[0].id],
  );
  check(
    'US1-3 result recorded',
    rec.rows[0].n === 1,
    `records=${rec.rows[0].n}`,
  );
  const cfg = cfgOf(docs.text);
  check(
    'US1-4 locked config: same-origin server, no proxy/url/sources/servers override',
    cfg.content.servers.length === 1 &&
      cfg.content.servers[0].url === '/' &&
      !('proxyUrl' in cfg) &&
      !('url' in cfg) &&
      !('sources' in cfg) &&
      !('servers' in cfg),
    JSON.stringify({ ...cfg, content: '<openapi>' }),
  );
  check(
    'US1-5/SC-003 persistAuth=false and nothing prefilled',
    cfg.persistAuth === false &&
      !('authentication' in cfg) &&
      !docs.text.includes(key),
  );
  const second = await post(3902, key);
  const third = await post(3902, key);
  check(
    'edge rate limit from reference => 429 (limit 2/min)',
    third.status === 429 && second.status === 200,
    `third=${third.text}`,
  );
} finally {
  s.p.kill();
}

log('# US3: production, reference disabled (API_DOCS unset)');
s = start({ NODE_ENV: 'production' }, 3903);
try {
  await up(3903);
  const a = await get(3903, '/docs');
  const b = await get(3903, '/openapi.json');
  check(
    'US3-2 /docs and /openapi.json => 404',
    a.status === 404 && b.status === 404,
    `${a.status} ${b.status}`,
  );
} finally {
  s.p.kill();
}

log('# US3: production startup with DEV_* present (SC-004)');
for (const name of ['DEV_API_KEY', 'DEV_INTERNAL_TOKEN']) {
  const r = start({ NODE_ENV: 'production', [name]: 'do-not-echo-me' }, 3904);
  const code = await new Promise((res) => r.p.on('exit', res));
  const o = r.out();
  check(
    `US3-1 ${name} => exit non-zero, names setting, no value`,
    code !== 0 && o.includes(name) && !o.includes('do-not-echo-me'),
    `exit=${code}: ${o.split('\n').filter((l) => l.includes(name))[0]}`,
  );
}
const e = start(
  { NODE_ENV: 'production', DEV_API_KEY: '', DEV_INTERNAL_TOKEN: '' },
  3905,
);
try {
  await up(3905);
  check('edge empty DEV_* in production => starts', true);
} finally {
  e.p.kill();
}

log('# US2: development');
s = start(
  { NODE_ENV: 'development', DEV_API_KEY: key, DEV_INTERNAL_TOKEN: TOKEN },
  3906,
);
try {
  await up(3906);
  const docs = await get(3906, '/docs');
  const cfg = cfgOf(docs.text);
  const sch = cfg.authentication?.securitySchemes ?? {};
  check(
    'US2-1 key and internal token prefilled',
    sch.apiKey?.token === key && sch.internalToken?.value === TOKEN,
  );
  check(
    'US2-2 persistAuth=true (typed values survive reload)',
    cfg.persistAuth === true,
  );
  const doc = JSON.parse((await get(3906, '/openapi.json')).text);
  check(
    'US2-4 internal endpoints listed with public ones',
    Object.keys(doc.paths).some((p) => p.startsWith('/internal')) &&
      '/v1/calculations' in doc.paths,
  );
  const pub = await post(3906, sch.apiKey.token);
  check(
    'SC-002 public call with the prefilled key => 200',
    pub.status === 200,
    `status ${pub.status}`,
  );
  const int = await get(3906, '/internal/metrics', {
    'x-internal-token': sch.internalToken.value,
  });
  check(
    'SC-002 internal call with prefilled token => 200',
    int.status === 200,
    `status ${int.status}`,
  );
} finally {
  s.p.kill();
}
s = start({ NODE_ENV: 'development' }, 3907);
try {
  await up(3907);
  const cfg = cfgOf((await get(3907, '/docs')).text);
  check(
    'US2-3 no credentials set => empty fields, works',
    !('authentication' in cfg) && cfg.persistAuth === true,
  );
} finally {
  s.p.kill();
}

await pool.query('DELETE FROM api_keys WHERE client_id = $1', [c.rows[0].id]);
await pool
  .query('DELETE FROM api_clients WHERE id = $1', [c.rows[0].id])
  .catch(() => {});
await pool.end();
log(failed ? `\n${failed} FAILED` : '\nALL PASS');
writeFileSync(OUT, lines.join('\n') + '\n');
process.exit(failed ? 1 : 0);
