#!/usr/bin/env node
/* global process, console, fetch, URL */
// Runs the live-API scenarios of specs/001-travel-emissions-mvp/quickstart.md (S1, S3-S8, S13)
// against a running API and prints one PASS/FAIL line per assertion plus the real response.
// Usage (from apps/mcp): API_URL=http://localhost:3000 API_KEY=tci_... node scripts/run-scenarios.mjs
import { isDeepStrictEqual as same } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const base = process.env.API_URL ?? 'http://localhost:3000';
const key = process.env.API_KEY;
if (!key) {
  console.error('API_KEY required');
  process.exit(2);
}
const H = {
  authorization: `Bearer ${key}`,
  'content-type': 'application/json',
};
const post = async (body) => {
  const r = await fetch(`${base}/v1/calculations`, {
    method: 'POST',
    headers: H,
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const get = async (p) => {
  const r = await fetch(`${base}${p}`, { headers: H });
  return { status: r.status, body: await r.json() };
};
let failed = 0;
const check = (name, cond) => {
  if (!cond) failed++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name}`);
};
const show = (o) => console.log('  ' + JSON.stringify(o).slice(0, 700));
const flight = (id, m, extra = {}) => ({
  id,
  type: 'flight',
  methodology: m,
  legs: [{ origin: 'CDG', destination: 'JFK' }],
  passengers: 1,
  cabin_class: 'economy',
  ...extra,
});
const defra = { id: 'defra', version: '2026' };

console.log('S1 explicit methodology');
const s1 = await post({ items: [flight('a', defra)] });
show(s1.body);
const i1 = s1.body.items[0];
check('status success', i1.status === 'success');
check(
  'methodology id + release + implementation_version',
  i1.methodology?.id === 'defra' &&
    i1.methodology?.version === '2026' &&
    !!i1.methodology?.implementation_version,
);
check('distance in km', i1.distance?.unit === 'km' && i1.distance.value > 0);

console.log('S3 missing methodology on one of two items; missing items array');
const { methodology: _m, ...noM } = flight('x', defra);
const s3 = await post({ items: [noM, flight('ok', defra)] });
show(s3.body);
check(
  'item x failed INVALID_INPUT',
  s3.body.items[0].status === 'failed' &&
    s3.body.items[0].error.code === 'INVALID_INPUT',
);
check('other item calculated', s3.body.items[1].status === 'success');
const s3b = await post({});
show(s3b);
check(
  'missing items => 400 INVALID_INPUT',
  s3b.status === 400 && s3b.body.code === 'INVALID_INPUT',
);

console.log('S4 unknown airport');
const s4 = await post({
  items: [
    flight('u', defra, { legs: [{ origin: 'ZZZ', destination: 'JFK' }] }),
  ],
});
show(s4.body.items[0]);
check(
  'failed REFERENCE_DATA_NOT_FOUND, no number',
  s4.body.items[0].status === 'failed' &&
    s4.body.items[0].error.code === 'REFERENCE_DATA_NOT_FOUND' &&
    !s4.body.items[0].emissions,
);

console.log(
  'S5 unsupported input (multi-leg is now supported by DEFRA; ADEME 20-50 seat band on a >5000 km route has no published factor)',
);
const s5 = await post({
  items: [
    {
      id: 'm',
      type: 'flight',
      methodology: { id: 'ademe' },
      legs: [{ origin: 'CDG', destination: 'JFK', seat_band: '20-50' }],
      passengers: 1,
    },
  ],
});
show(s5.body.items[0]);
check(
  'unsupported UNSUPPORTED_INPUT_COMBINATION, no fallback',
  s5.body.items[0].status === 'unsupported' &&
    s5.body.items[0].error.code === 'UNSUPPORTED_INPUT_COMBINATION' &&
    !s5.body.items[0].emissions,
);

console.log('S6 include_audit + GET by id');
const s6 = await post({
  items: [flight('a', defra)],
  options: { include_audit: true },
});
const a = s6.body.items[0].audit;
show(a);
check(
  'audit lists factor and source references',
  a?.factor_references?.length > 0 && a?.source_references?.length > 0,
);
const stored = await get(
  `/v1/calculations/${s6.body.calculation_id}?include_audit=true`,
);
check('stored result identical', same(stored.body.items, s6.body.items));
const replay = await get(`/v1/calculations/${s6.body.calculation_id}/replay`);
show(replay.body);
check('replay returns 200', replay.status === 200);

console.log('S7 supported + unsupported + incompatible boundary');
const s7 = await post({
  items: [
    flight('sup', defra),
    {
      id: 'uns',
      type: 'flight',
      methodology: { id: 'ademe' },
      legs: [{ origin: 'CDG', destination: 'JFK', seat_band: '20-50' }],
      passengers: 1,
    },
    {
      id: 'inc',
      type: 'flight',
      methodology: { id: 'ademe' },
      legs: [{ origin: 'CDG', destination: 'NCE', seat_band: '101-220' }],
      passengers: 1,
    },
  ],
});
show({
  status: s7.body.status,
  total: s7.body.total,
  items: s7.body.items.map((i) => [i.id, i.status]),
});
check(
  'per-item outcomes',
  s7.body.items.map((i) => i.status).join() === 'success,unsupported,success',
);
check(
  'total partial, ids excluded (unsupported item; ADEME boundary has "unknown", so not addable to DEFRA)',
  s7.body.total.aggregation_status === 'partial' &&
    s7.body.total.excluded_items.length === 2,
);

console.log('S8 discovery, pin, unknown release');
const s8 = await get('/v1/methodologies');
show(
  s8.body.methodologies.map((m) => [
    m.id,
    m.releases.map((r) => `${r.version}:${r.status}`),
  ]),
);
check(
  'defra + ademe listed',
  ['defra', 'ademe'].every((id) =>
    s8.body.methodologies.some((m) => m.id === id),
  ),
);
check('pinned release used', i1.methodology.version === '2026');
const s8b = await post({
  items: [flight('p', { id: 'defra', version: '9999' })],
});
show(s8b.body.items[0]);
check(
  'unknown release => METHODOLOGY_VERSION_NOT_FOUND',
  s8b.body.items[0].error?.code === 'METHODOLOGY_VERSION_NOT_FOUND',
);

console.log('S13 MCP (stdio, separate process) vs REST');
const client = new Client({ name: 'validation', version: '0' });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: ['node_modules/tsx/dist/cli.mjs', 'src/main.ts'],
    cwd: new URL('..', import.meta.url).pathname.replace(
      /^\/([A-Za-z]:)/,
      '$1',
    ),
    env: { ...process.env, CALCULATION_RECORDS: 'off', API_AUTH: 'off' },
    stderr: 'inherit',
  }),
);
const tools = (await client.listTools()).tools.map((t) => t.name);
check(
  'tools discovered',
  tools.includes('calculate_emissions') && tools.includes('list_methodologies'),
);
const body = {
  items: [
    flight('a', defra),
    flight(
      'b',
      { id: 'ademe' },
      {
        legs: [{ origin: 'CDG', destination: 'NCE', seat_band: '101-220' }],
        cabin_class: undefined,
      },
    ),
  ],
  options: { include_audit: true },
};
const viaRest = (await post(body)).body;
const viaMcp = (
  await client.callTool({ name: 'calculate_emissions', arguments: body })
).structuredContent;
const strip = ({ calculation_id: _c, ...r }) => r;
show({
  rest: strip(viaRest).items.map((i) => i.emissions),
  mcp: strip(viaMcp).items.map((i) => i.emissions),
});
check(
  'identical result (ignoring calculation_id)',
  same(strip(viaRest), strip(viaMcp)),
);
const bad = await client.callTool({
  name: 'calculate_emissions',
  arguments: {},
});
check('invalid envelope rejected', bad.isError === true);
await client.close();

console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
