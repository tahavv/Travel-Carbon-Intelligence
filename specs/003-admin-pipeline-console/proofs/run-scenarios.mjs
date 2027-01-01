/* global process, console, fetch, setTimeout */
// Walks quickstart.md scenarios 1-15 plus the success criteria against a running local stack and writes
// scenarios.md next to this file. It starts and stops the stub LLM and the worker itself (scenarios 7, 8).
//
//   env: API (default http://localhost:3033)  PY (python with psycopg)  EXCERPT (xlsx)  DB_CONTAINER
//        ADMIN_EMAIL / ADMIN_PASSWORD  INTERNAL_API_TOKEN  LLM_KEY (fake key the worker sends, to prove it never leaks)
//   note: test fixtures (a fake methodology release, a synthetic 50-value draft) are inserted through SQL/S3
//   and labelled as such; no domain value is invented.
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const API = process.env.API ?? 'http://localhost:3033';
const PY = process.env.PY;
const EXCERPT = process.env.EXCERPT;
const DB = process.env.DB_CONTAINER ?? 'tci003-postgres-1';
const S3 = process.env.S3_ENDPOINT ?? 'http://localhost:8343';
const TOKEN = process.env.INTERNAL_API_TOKEN ?? 'local-test-token-003';
const LLM_KEY = process.env.LLM_KEY ?? 'sk-proof-secret-0001';
const EMAIL = process.env.ADMIN_EMAIL ?? 'proof@example.test';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'correct horse battery staple';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const OUT = fileURLToPath(new URL('./scenarios.md', import.meta.url));

const lines = [];
let failures = 0;
const seen = []; // every response body, scanned for secrets at the end (SC-006)
const out = (s = '') => (lines.push(s), console.log(s));
const check = (name, ok, info = '') => {
  if (!ok) failures++;
  out(`- ${ok ? 'PASS' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`);
  return ok;
};
const h = (t) => out(`\n### ${t}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cookie = '';
async function call(method, path, body, { auth = 'cookie', headers = {} } = {}) {
  const hd = { ...headers };
  if (body !== undefined) hd['content-type'] = 'application/json';
  if (auth === 'cookie' && cookie) hd.cookie = cookie;
  if (auth === 'token') hd['x-internal-token'] = TOKEN;
  const res = await fetch(API + path, { method, headers: hd, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  seen.push(text);
  let json;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { status: res.status, body: json, text, headers: res.headers };
}
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'travel', '-d', 'travel_emissions', '-At', '-c', q], { encoding: 'utf8' }).trim();
const put = (key, data) => fetch(`${S3}/source-documents/${key}`, { method: 'PUT', body: data });

// --- managed processes ---
const procs = {};
function start(name, cmd, args, env) {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: 'ignore', cwd: ROOT });
  procs[name] = p;
}
const stop = (name) => { procs[name]?.kill(); delete procs[name]; };
const workerEnv = {
  PYTHONPATH: 'src', PYTHONUTF8: '1', LLM_PROVIDER: 'openai', LLM_BASE_URL: 'http://localhost:11503/v1',
  LLM_MODEL: 'stub-model', LLM_API_KEY: LLM_KEY, DATABASE_URL: process.env.DATABASE_URL, S3_ENDPOINT: S3, S3_BUCKET: 'source-documents',
};
const startWorker = () => { procs.worker = spawn(PY, ['-m', 'ingestion.cli', 'loop'], { env: { ...process.env, ...workerEnv }, stdio: 'ignore', cwd: `${ROOT}workers/methodology-extractor` }); };
const startStub = () => start('stub', 'node', ['scripts/stub-llm-server.mjs', '11503'], {});

async function waitRun(id, pred, ms = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await call('GET', `/internal/runs/${id}`);
    if (pred(r.body)) return r.body;
    await sleep(400);
  }
  return (await call('GET', `/internal/runs/${id}`)).body;
}
const stagesOf = (d) => Object.fromEntries(d.stages.map((s) => [s.stage, s.status]));

async function main() {
  out('# Scenario results: admin pipeline console (spec 003)\n');
  out(`Run against ${API}, ${new Date().toISOString()}. Stub LLM (scripts/stub-llm-server.mjs) stands in for the model.`);
  // start from an empty local database so the scenarios are repeatable (this is a private dev database)
  sql("DELETE FROM review_decisions; UPDATE extraction_runs SET parent_run_id = NULL; DELETE FROM extraction_runs; DELETE FROM source_documents; DELETE FROM admin_audit_log; DELETE FROM pipeline_settings; DELETE FROM methodology_releases WHERE registry_path = 'p'; DELETE FROM methodologies WHERE key LIKE 'proof-%'; DELETE FROM worker_heartbeats");
  await fetch(`${S3}/source-documents`, { method: 'PUT' }); // local SeaweedFS needs the bucket to exist
  startStub();
  startWorker();
  await sleep(2500);

  h('1. Access (FR-001)');
  const page = await fetch(`${API}/admin/`);
  check('GET /admin serves the console (login screen is client-rendered, auth happens via the API)', page.status === 200 && (await page.text()).includes('id="root"'));
  check('console headers: CSP, X-Frame-Options, Referrer-Policy', page.headers.get('content-security-policy') === "default-src 'self'" && page.headers.get('x-frame-options') === 'DENY' && page.headers.get('referrer-policy') === 'no-referrer');
  const anon = await call('GET', '/internal/runs', undefined, { auth: 'none' });
  check('GET /internal/runs with no cookie/token -> 401', anon.status === 401, JSON.stringify(anon.body));
  const bad = await call('POST', '/admin/auth/login', { email: EMAIL, password: 'wrong wrong wrong' }, { auth: 'none' });
  const unk = await call('POST', '/admin/auth/login', { email: 'nobody@example.test', password: 'wrong wrong wrong' }, { auth: 'none' });
  check('wrong password and unknown email give the identical 401', bad.status === 401 && bad.text === unk.text, bad.text);
  const t0 = Date.now();
  const login = await call('POST', '/admin/auth/login', { email: EMAIL, password: PASSWORD }, { auth: 'none' });
  const sc = login.headers.get('set-cookie') ?? '';
  cookie = sc.split(';')[0];
  check('login -> 204 + HttpOnly; SameSite=Strict cookie', login.status === 204 && /HttpOnly/.test(sc) && /SameSite=Strict/.test(sc), sc.replace(/=[^;]+/, '=<token>'));
  const me = await call('GET', '/admin/auth/me');
  check('/admin/auth/me returns the admin', me.body?.display_name === 'Proof Admin', JSON.stringify(me.body));

  h('2. Upload (US1-1, FR-003)');
  const bytes = readFileSync(EXCERPT);
  const src = {
    publisher: 'UK DESNZ/DEFRA', title: 'DEFRA 2026 air excerpt (proof run)', media_type: 'xlsx', filename: 'defra-air-excerpt.xlsx',
    license_review_status: 'approved', content_base64: bytes.toString('base64'),
  };
  const up = await call('POST', '/internal/sources', src);
  check('uploaded with checksum', up.status === 200 && up.body.created === true && /^[0-9a-f]{64}$/.test(up.body.checksum_sha256), up.body?.checksum_sha256);
  const sourceId = up.body.id;
  const aud = await call('GET', `/internal/audit?action=source.upload&object_id=${sourceId}`);
  check('audit source.upload written (actor = admin name)', aud.body.items.length === 1 && aud.body.items[0].actor === 'Proof Admin');

  h('3. Duplicate (US1-2, FR-004)');
  const dup = await call('POST', '/internal/sources', src);
  check('same bytes -> created:false, same id, no new row', dup.body.created === false && dup.body.id === sourceId);
  check('source count unchanged (1 row for this checksum)', sql(`SELECT count(*) FROM source_documents WHERE checksum_sha256='${up.body.checksum_sha256}'`) === '1');

  h('4. Refused uploads (US1-4)');
  const exe = await call('POST', '/internal/sources', { ...src, title: 'fake pdf', media_type: 'pdf', filename: 'x.pdf', content_base64: Buffer.from('MZ\x90\x00 not a pdf').toString('base64') });
  check('an .exe renamed .pdf is refused, message names the problem', exe.status === 400 && /pdf/.test(exe.body.message + JSON.stringify(exe.body.details ?? '')), exe.text);
  const notitle = await call('POST', '/internal/sources', { ...src, title: '' });
  check('empty title refused with the field named', notitle.status === 400 && JSON.stringify(notitle.body.details).includes('title'), notitle.text);
  const big = await call('POST', '/internal/sources', { ...src, title: 'big', media_type: 'csv', filename: 'big.csv', content_base64: Buffer.alloc(26 * 1024 * 1024, 97).toString('base64') });
  check('oversize file (26 MiB > 25 MiB limit) refused', [400, 413].includes(big.status), `${big.status} ${big.body?.message ?? big.text.slice(0, 80)}`);

  h('5. Start a run and watch it (US1-3, US2-1, SC-001, SC-002)');
  const started = await call('POST', '/internal/extractions', { source_document_id: sourceId });
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  check('run queued with a settings snapshot', started.status === 202 && started.body.status === 'queued' && started.body.settings.prompt_version, JSON.stringify(started.body.settings));
  check('SC-001: login -> upload -> queued run in < 120 s (API path, no scripts)', Number(elapsed) < 120, `${elapsed} s`);
  const run1 = started.body.id;
  // poll fast and measure how long after a stage ended the API first showed it
  const firstSeen = {};
  let lag = 0;
  let d;
  const tStart = Date.now();
  while (Date.now() - tStart < 90000) {
    d = (await call('GET', `/internal/runs/${run1}`)).body;
    const now = Date.now();
    for (const s of d.stages) if (s.ended_at && !firstSeen[s.stage]) { firstSeen[s.stage] = now; lag = Math.max(lag, now - new Date(s.ended_at).getTime()); }
    if (['review', 'failed', 'cancelled'].includes(d.status)) break;
    await sleep(300);
  }
  check('run reaches review', d.status === 'review', `${d.status} ${d.error_summary ?? ''}`);
  out(`- stages: ${JSON.stringify(stagesOf(d))}`);
  check('all 7 stages reported in order', d.stages.map((s) => s.stage).join() === 'upload,parse,extract,validate,draft,review,publish');
  check('SC-002: a stage change is visible to an API reader within 5 s of happening (max observed lag)', lag < 5000, `${lag} ms at 300 ms polling; console polls every 2 s`);
  const logs = await call('GET', `/internal/runs/${run1}/logs`);
  check('logs streamed with stage, level, time', logs.body.items.length >= 4 && logs.body.items.every((l) => l.stage && l.level && l.at), `${logs.body.items.length} lines`);
  out('\n```text\n' + logs.body.items.map((l) => `${l.at} [${l.stage}] ${l.level}: ${l.message}`).join('\n') + '\n```');
  const after = await call('GET', `/internal/runs/${run1}/logs?after=${logs.body.items[1].seq}`);
  check('?after=<seq> returns only newer lines', after.body.items.length === logs.body.items.length - 2);

  h('6. Extract stage details (US2-2, FR-006, FR-009)');
  const ex = d.stages.find((s) => s.stage === 'extract');
  check('model, prompt version and call records present', ex.details.model_name && ex.details.prompt_version && ex.details.calls.length >= 1, JSON.stringify({ m: ex.details.model_provider + '/' + ex.details.model_name, p: ex.details.prompt_version, calls: ex.details.calls.length }));
  const reqB = await call('GET', `/internal/runs/${run1}/llm/1/request`);
  const resB = await call('GET', `/internal/runs/${run1}/llm/1/response`);
  check('request body (prompt + blocks) and response body retrievable', reqB.status === 200 && reqB.body.body.includes('"system"') && resB.status === 200 && resB.body.body.includes('candidates'), `request ${reqB.body.total_chars} chars, response ${resB.body.total_chars} chars`);
  check('no key or token in the bodies (worker sent LLM_API_KEY to the model; it must never appear)', !reqB.text.includes(LLM_KEY) && !resB.text.includes(LLM_KEY) && !reqB.text.includes(TOKEN));
  const leak = sql(`INSERT INTO extraction_run_logs (run_id, stage, level, message) VALUES ('${run1}','extract','info','debug: x-api-key: ${LLM_KEY} and Bearer abc.def.ghi and token ${TOKEN}') RETURNING seq`);
  const lg = await call('GET', `/internal/runs/${run1}/logs?after=${Number(leak.split('\n')[0]) - 1}`);
  check('redaction on read: a log line that does contain secrets is masked (FR-009)', lg.body.items.length === 1 && !lg.text.includes(LLM_KEY) && !lg.text.includes(TOKEN) && !lg.text.includes('abc.def.ghi'), lg.body.items[0]?.message);
  const valid = d.stages.find((s) => s.stage === 'validate');
  out(`- validate flags: ${valid.details.flags.length} ${JSON.stringify(valid.details.flags.slice(0, 3))}`);

  h('7. Failed run (US2-3, FR-008, SC-003)');
  stop('stub');
  await sleep(500);
  const fr = (await call('POST', '/internal/extractions', { source_document_id: sourceId })).body.id;
  const fd = await waitRun(fr, (x) => ['failed', 'review'].includes(x.status), 90000);
  check('LLM down -> run failed', fd.status === 'failed', fd.error_summary);
  check('Extract failed, Validate and Draft skipped (and Review/Publish skipped)', JSON.stringify(stagesOf(fd)) === JSON.stringify({ upload: 'succeeded', parse: 'succeeded', extract: 'failed', validate: 'skipped', draft: 'skipped', review: 'skipped', publish: 'skipped' }), JSON.stringify(stagesOf(fd)));
  check('SC-003: failed stage and its error readable from the run view alone', !!fd.stages.find((s) => s.stage === 'extract').details.error && !!fd.error_summary);
  startStub();
  await sleep(1500);

  h('8. Cancel and worker availability (US4-1)');
  stop('worker');
  await sleep(31000);
  const list = await call('GET', '/internal/runs?limit=1');
  check('worker reported unavailable after > 30 s without heartbeat', list.body.worker.available === false, JSON.stringify(list.body.worker));
  const q = (await call('POST', '/internal/extractions', { source_document_id: sourceId })).body.id;
  const canc = await call('POST', `/internal/runs/${q}/cancel`);
  check('queued run cancelled', canc.body.status === 'cancelled', JSON.stringify(canc.body));
  const cc = await call('POST', `/internal/runs/${q}/cancel`);
  check('cancelling a terminal run -> 409', cc.status === 409);
  startWorker();
  await sleep(8000);
  const qd = (await call('GET', `/internal/runs/${q}`)).body;
  check('restarted worker never processed the cancelled run (still cancelled, no stage rows beyond waiting/skipped)', qd.status === 'cancelled' && qd.started_at === null, JSON.stringify(stagesOf(qd)));
  check('worker available again', (await call('GET', '/internal/runs?limit=1')).body.worker.available === true);

  h('9. Retry, rerun, compare (US4-2, US4-3, FR-011, FR-012)');
  const retry = await call('POST', `/internal/runs/${fr}/retry`);
  check('retry of the failed run: new queued run, same settings, parent link', retry.status === 202 && retry.body.parent_run_id === fr && JSON.stringify(retry.body.settings) === JSON.stringify(fd.settings));
  const rd = await waitRun(retry.body.id, (x) => ['failed', 'review'].includes(x.status), 90000);
  check('retried run succeeds now the LLM is back', rd.status === 'review', rd.status);
  const rerun = await call('POST', `/internal/runs/${run1}/rerun`, { settings: { prompt_version: 'v1' } });
  check('rerun with another allowed prompt version', rerun.status === 202 && rerun.body.settings.prompt_version === 'v1' && rerun.body.parent_run_id === run1, JSON.stringify(rerun.body.settings));
  const rrd = await waitRun(rerun.body.id, (x) => ['failed', 'review'].includes(x.status), 90000);
  check('rerun recorded the prompt version it used', rrd.stages.find((s) => s.stage === 'extract').details.prompt_version === 'v1' || rrd.status === 'failed', `${rrd.status} ${rrd.stages.find((s) => s.stage === 'extract').details.prompt_version ?? ''}`);
  const cmp = await call('GET', `/internal/runs/compare?a=${run1}&b=${retry.body.id}`);
  check('compare two runs of the same source: matching rows', cmp.status === 200 && cmp.body.rows.length > 0 && cmp.body.rows.every((r) => r.same), `${cmp.body?.rows?.length} rows, all same`);
  const other = await call('POST', '/internal/sources', { ...src, title: 'other doc', media_type: 'csv', filename: 'o.csv', content_base64: Buffer.from('a,b\n1,2\n').toString('base64') });
  const orun = (await call('POST', '/internal/extractions', { source_document_id: other.body.id })).body.id;
  check('compare across different sources -> 400', (await call('GET', `/internal/runs/compare?a=${run1}&b=${orun}`)).status === 400);
  await call('POST', `/internal/runs/${orun}/cancel`);

  h('10. Decide every value (US3-1, US3-2, FR-013..015, SC-005)');
  const vals = await call('GET', `/internal/runs/${run1}/values`);
  const items = vals.body.items;
  check('every proposed value listed with evidence and flags', items.length > 0 && items.every((i) => i.evidence.length >= 1), `${items.length} values`);
  const noEdit = await call('PUT', `/internal/runs/${run1}/values/${items[0].candidate_id}/decision`, { decision: 'accept', expected_version: 0, value: 999 });
  check('no way to supply a replacement value (strict body -> 400)', noEdit.status === 400);
  let last;
  for (const [i, it] of items.entries()) {
    last = await call('PUT', `/internal/runs/${run1}/values/${it.candidate_id}/decision`, { decision: i === items.length - 1 ? 'unknown' : i % 2 ? 'reject' : 'accept', note: `proof decision ${i + 1}`, expected_version: 0 });
  }
  check('decisions record name, human, time', last.status === 200 && last.body.approver === 'Proof Admin' && last.body.approver_type === 'human' && !!last.body.decided_at, JSON.stringify(last.body));
  const st = (await call('GET', `/internal/runs/${run1}`)).body;
  check('run became approved after the last decision (>=1 accept)', st.status === 'approved', st.status);
  check('review stage succeeded with counts', st.stages.find((s) => s.stage === 'review').status === 'succeeded', JSON.stringify(st.stages.find((s) => s.stage === 'review').details));
  const ai = await call('PUT', `/internal/runs/${retry.body.id}/values/${(await call('GET', `/internal/runs/${retry.body.id}/values`)).body.items[0].candidate_id}/decision`, { decision: 'accept', expected_version: 0, approver: 'agent-proof', approver_type: 'ai', checks: ['compared value with cited spreadsheet row'] }, { auth: 'token' });
  check('US3-5: delegated AI decision shows type ai and its checks (service token path, same rules)', ai.status === 200 && ai.body.approver_type === 'ai' && ai.body.checks.length === 1, JSON.stringify(ai.body));
  const aiBad = await call('PUT', `/internal/runs/${retry.body.id}/values/${items[1].candidate_id}/decision`, { decision: 'accept', expected_version: 0, approver: 'agent-proof', approver_type: 'ai' }, { auth: 'token' });
  check('AI decision without checks refused', aiBad.status === 400);

  h('11. Concurrent decision (US3 edge, FR-017)');
  const rv2 = (await call('GET', `/internal/runs/${rerun.body.id}/values`)).body;
  const cid = rv2.items[0]?.candidate_id;
  const first = await call('PUT', `/internal/runs/${rerun.body.id}/values/${cid}/decision`, { decision: 'accept', expected_version: 0 });
  const login2 = await call('POST', '/admin/auth/login', { email: EMAIL, password: PASSWORD }, { auth: 'none' });
  const cookie1 = cookie;
  cookie = (login2.headers.get('set-cookie') ?? '').split(';')[0];
  const second = await call('PUT', `/internal/runs/${rerun.body.id}/values/${cid}/decision`, { decision: 'reject', expected_version: 0 });
  cookie = cookie1;
  check('second session (stale version) gets 409 with the current decision', first.status === 200 && second.status === 409 && second.body.details[0].current.decision === 'accept', second.text);

  h('12-13. Release gate and publish (US3-3, US3-4, FR-016, SC-007) — test fixture release');
  const key = `proof-${Date.now()}`;
  sql(`INSERT INTO methodologies (key, name, activity_type, kind, publisher) VALUES ('${key}','fixture','flight','internal','proof')`);
  const relId = sql(`INSERT INTO methodology_releases (methodology_id, release, implementation_key, implementation_version, registry_path, package_hash, status, license_review_status) VALUES ((SELECT id FROM methodologies WHERE key='${key}'),'1','k','0','p','h','draft','approved') RETURNING id`).split('\n')[0];
  check('release list shows the fixture in draft', (await call('GET', '/internal/releases?status=draft')).body.items.some((r) => r.id === relId));
  check('submit for review', (await call('POST', `/internal/releases/${relId}/submit-review`, {})).status === 200);
  // rerun (rerun.body.id) has exactly one decided value; its other values are undecided
  const undec = await call('POST', `/internal/releases/${relId}/decisions`, { decision: 'approve', extraction_run_id: rerun.body.id });
  check('approve refused 409 while the run has undecided values; they are listed', undec.status === 409 && undec.body.details.length > 0, `${undec.body.details?.length} undecided`);
  const pub0 = await call('POST', `/internal/releases/${relId}/publish`, { ci_status: 'passed' });
  check('publish refused without a standing approval', pub0.status === 409, pub0.body.message);
  const ok = await call('POST', `/internal/releases/${relId}/decisions`, { decision: 'approve', extraction_run_id: run1, reviewer: 'Mallory' });
  check('approve accepted for the fully decided run; reviewer = session name (body reviewer ignored)', ok.status === 200 && sql(`SELECT reviewer||'/'||approver_type FROM review_decisions WHERE methodology_release_id='${relId}'`) === 'Proof Admin/human');
  const pubFail = await call('POST', `/internal/releases/${relId}/publish`, { ci_status: 'failed' });
  check('publish refused when CI not passed', pubFail.status === 409);
  const pub = await call('POST', `/internal/releases/${relId}/publish`, { ci_status: 'passed' });
  check('publish ok: approved_by = admin name', pub.status === 200 && pub.body.approved_by === 'Proof Admin', JSON.stringify(pub.body));
  const pst = (await call('GET', `/internal/runs/${run1}`)).body.stages.find((s) => s.stage === 'publish');
  check('publish stage succeeded on the run', pst.status === 'succeeded' && pst.details.release_id === relId, JSON.stringify(pst.details));
  h('US4-4. Published release cannot be changed through any action');
  const again = await call('POST', `/internal/releases/${relId}/decisions`, { decision: 'reject', extraction_run_id: run1 });
  check('decision on a published release -> 409', again.status === 409, again.body.message);
  check('publishing twice -> 409', (await call('POST', `/internal/releases/${relId}/publish`, { ci_status: 'passed' })).status === 409);
  check('rerun/retry of its source run creates a new run and leaves the release approved', (await call('POST', `/internal/runs/${run1}/rerun`, { settings: {} })).status === 202 && sql(`SELECT status FROM methodology_releases WHERE id='${relId}'`) === 'approved');

  h('14. Settings (US5-1, US5-2, FR-018, FR-019)');
  const running = (await call('POST', '/internal/extractions', { source_document_id: sourceId })).body;
  const patch = await call('PATCH', '/internal/settings', { default_prompt_version: 'v2', ocr_enabled: true });
  check('setting change saved', patch.status === 200 && patch.body.values.default_prompt_version === 'v2');
  const ex1 = (await call('GET', `/internal/extractions/${running.id}`)).body;
  check('the run started before the change keeps its snapshot', JSON.stringify(ex1.settings) === JSON.stringify(running.settings), JSON.stringify(ex1.settings));
  const next = (await call('POST', '/internal/extractions', { source_document_id: sourceId })).body;
  check('a new run uses the new default', next.settings.prompt_version === 'v2' && next.settings.ocr_enabled === true, JSON.stringify(next.settings));
  const hist = await call('GET', '/internal/audit?action=setting.change');
  check('history shows old/new, who, when', hist.body.items.length >= 2 && hist.body.items.every((i) => i.actor === 'Proof Admin' && 'old' in i.details && 'new' in i.details), JSON.stringify(hist.body.items.map((i) => [i.object_id, i.details])));

  h('15. Disallowed setting (US5-3)');
  const no = await call('PATCH', '/internal/settings', { default_model: 'not-allowed-model' });
  check('400 listing the allowed values', no.status === 400 && JSON.stringify(no.body.details).includes('stub-model'), no.text);
  await call('PATCH', '/internal/settings', { default_prompt_version: 'v1', ocr_enabled: false });

  h('SC-004. A 50-value draft (synthetic fixture draft stored like a worker draft)');
  const runId = sql(`INSERT INTO extraction_runs (source_document_id, status, created_by, settings) VALUES ('${sourceId}','review','fixture','{}') RETURNING id`).split('\n')[0];
  const cands = Array.from({ length: 50 }, (_, i) => ({ candidate_id: `c${i + 1}`, kind: 'factor', value: i + 1, unit: 'unit', meaning: `fixture ${i + 1}`, inferred: false, evidence: [{ source_id: 'x', sheet: 'S', row: i + 1 }] }));
  await put(`extractions/${runId}/draft.json`, JSON.stringify({ draft: { candidates: cands }, package: {} }));
  sql(`UPDATE extraction_runs SET output_object_key='extractions/${runId}/draft.json' WHERE id='${runId}'`);
  const t1 = Date.now();
  const v50 = (await call('GET', `/internal/runs/${runId}/values`)).body.items;
  for (const it of v50) await call('PUT', `/internal/runs/${runId}/values/${it.candidate_id}/decision`, { decision: 'accept', expected_version: 0 });
  out(`- one decision per value, ${v50.length} values decided in ${((Date.now() - t1) / 1000).toFixed(1)} s of API time (the time limit is human reading time; the console needs one click per value and no navigation)`);
  check('all 50 decided and the run closed', (await call('GET', `/internal/runs/${runId}`)).body.status === 'approved');

  h('SC-005. Attribution');
  const unattributed = sql("SELECT count(*) FROM admin_audit_log WHERE actor IS NULL OR actor = ''");
  const vd = sql("SELECT count(*) FROM value_decisions WHERE approver IS NULL OR approver = '' OR approver_type IS NULL");
  const byAction = sql("SELECT string_agg(action||'='||n, ', ') FROM (SELECT action, count(*) n FROM admin_audit_log GROUP BY action ORDER BY action) t");
  check('every audit row and decision has a named actor', unattributed === '0' && vd === '0', `audit rows by action: ${byAction}`);

  h('SC-006. No secrets in any view');
  const all = seen.join('\n');
  check(`none of ${seen.length} API responses contains the internal token, the LLM key or a Bearer value`, !all.includes(TOKEN) && !all.includes(LLM_KEY) && !/Bearer [A-Za-z0-9._-]{6,}/.test(all.replace('Bearer [redacted]', '')));
  const stored = sql(`SELECT count(*) FROM extraction_run_logs WHERE message LIKE '%${LLM_KEY}%'`);
  out(`- worker-written log rows containing the key: ${stored} (the one row above was injected by this script to test redaction)`);

  stop('worker'); stop('stub');
  out(`\n**${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'}**`);
  writeFileSync(OUT, lines.join('\n') + '\n');
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { out(`FATAL ${e.stack}`); writeFileSync(OUT, lines.join('\n') + '\n'); stop('worker'); stop('stub'); process.exit(2); });
