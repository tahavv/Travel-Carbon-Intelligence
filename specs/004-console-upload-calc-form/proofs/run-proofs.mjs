/* global process, console, fetch */
// API-level proof of spec 004 against a live stack (Postgres + SeaweedFS + API, worker run separately).
// usage: API=http://localhost:3044 TOKEN=... node run-proofs.mjs <synthetic.xlsx> <out-dir>
import { readFileSync, writeFileSync } from 'node:fs';
const API = process.env.API, TOKEN = process.env.TOKEN;
const [, , xlsx, out] = process.argv;
const H = { 'content-type': 'application/json', 'x-internal-token': TOKEN };
const call = async (m, p, b) => {
  const r = await fetch(API + p, { method: m, headers: H, body: b && JSON.stringify(b) });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const log = {};
const save = (k, v) => { log[k] = v; console.log(`\n## ${k}\n` + JSON.stringify(v, null, 2).slice(0, 1800)); };

// Feature A: the two calls the console chains (upload+store, then start a run)
const file = readFileSync(xlsx);
const up = await call('POST', '/internal/sources', {
  publisher: 'Synthetic', title: 'Synthetic DEFRA-shaped excerpt (spec 004 proof)', media_type: 'xlsx',
  filename: 'synthetic-defra-shaped.xlsx', license_review_status: 'approved', content_base64: file.toString('base64'),
});
save('A1 POST /internal/sources', { status: up.status, id: up.body.id, created: up.body.created, object_key: up.body.object_key, checksum: up.body.checksum_sha256 });
const run = await call('POST', '/internal/extractions', { source_document_id: up.body.id, settings: { model: 'stub', prompt_version: 'v1' } });
save('A2 POST /internal/extractions', { status: run.status, id: run.body.id, run_status: run.body.status, settings: run.body.settings });
const bad = await call('POST', '/internal/sources', { publisher: 'x', title: 'y', media_type: 'pdf', filename: 'a.pdf', content_base64: Buffer.from('not a pdf').toString('base64') });
save('A3 upload check (wrong content) -> envelope', bad);
writeFileSync(`${out}/run-id.txt`, run.body.id);

// Feature B: methodologies (descriptors), airport typeahead, calculations
const ms = await call('GET', '/internal/console/methodologies');
save('B1 GET /internal/console/methodologies (ids + input fields)', ms.body.methodologies.map((m) => ({
  id: m.id, kind: m.kind, fields: (m.input_fields ?? m.releases[0]?.input_fields).map((f) => `${f.name}${f.required ? '*' : ''}:${f.scope}${f.options ? '[' + f.options.join('|') + ']' : ''}`) })));
save('B2 airport typeahead "charles" / "nice" / "JFK"', {
  charles: (await call('GET', '/internal/console/airports/search?q=charles&limit=3')).body.airports.map((a) => `${a.iata} ${a.name} ${a.country}`),
  nice: (await call('GET', '/internal/console/airports/search?q=nice&limit=3')).body.airports.map((a) => `${a.iata} ${a.name} ${a.country}`),
  jfk: (await call('GET', '/internal/console/airports/search?q=JFK&limit=2')).body.airports.map((a) => `${a.iata} ${a.name} ${a.country}`),
});
const req = { options: { carbon_unit: 'kg', include_audit: true }, items: [
  { id: 'defra-1', type: 'flight', methodology: { id: 'defra' }, legs: [{ origin: 'CDG', destination: 'JFK' }], passengers: 2, cabin_class: 'economy' },
  { id: 'ademe-1', type: 'flight', methodology: { id: 'ademe' }, legs: [{ origin: 'CDG', destination: 'NCE', seat_band: '101-220' }], passengers: 1 },
  { id: 'tim-1', type: 'flight', methodology: { id: 'tim' }, travel_date: '2027-03-01', legs: [{ origin: 'CDG', destination: 'JFK', operating_carrier: 'AF', flight_number: 8 }], passengers: 1, cabin_class: 'economy' },
] };
const viaConsole = await call('POST', '/internal/console/calculations', req);
const viaV1 = await call('POST', '/v1/calculations', req);
const strip = ({ calculation_id, ...r }) => r;
save('B3 console calculation (per item status/total)', { http: viaConsole.status, status: viaConsole.body.status, total: viaConsole.body.total,
  items: viaConsole.body.items.map((i) => ({ id: i.id, status: i.status, emissions: i.emissions, distance: i.distance, methodology: i.methodology, error: i.error, factor: i.audit?.factor_references?.[0]?.factor_id ?? i.audit?.factor_references?.[0] })) });
save('B4 PARITY console vs POST /v1/calculations (API_AUTH=off)', { identical_ignoring_calculation_id: JSON.stringify(strip(viaConsole.body)) === JSON.stringify(strip(viaV1.body)) });
save('B5 error envelope (empty items)', await call('POST', '/internal/console/calculations', { items: [] }));
writeFileSync(`${out}/api-run.json`, JSON.stringify(log, null, 2));
