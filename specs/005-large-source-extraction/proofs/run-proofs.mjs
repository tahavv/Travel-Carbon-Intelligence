/* global process, console, fetch */
// Live proof of spec 005: upload a REAL source through the API, start a run, follow per-chunk progress, print the
// stage details and log. usage: API=http://localhost:3045 TOKEN=... node run-proofs.mjs <file> <publisher> <title> [--prompt v1|v2] [--retry-of RUN]
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
const API = process.env.API, TOKEN = process.env.TOKEN;
const [, , file, publisher, title, ...flags] = process.argv;
const H = { 'content-type': 'application/json', 'x-internal-token': TOKEN };
const call = async (m, p, b) => {
  const r = await fetch(API + p, { method: m, headers: H, body: b && JSON.stringify(b) });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const data = readFileSync(file);
const up = await call('POST', '/internal/sources', {
  publisher, title, media_type: extname(file).slice(1), filename: basename(file), license_review_status: 'approved',
  content_base64: data.toString('base64'),
});
console.log(`upload ${basename(file)} (${data.length} bytes): HTTP ${up.status}, id ${up.body?.id}, created ${up.body?.created}`);
if (up.status !== 200) { console.log(JSON.stringify(up.body)); process.exit(1); }
const settings = { model: 'stub-model', prompt_version: flags.includes('--prompt') ? flags[flags.indexOf('--prompt') + 1] : 'v1' };
const retryOf = flags.includes('--retry-of') ? flags[flags.indexOf('--retry-of') + 1] : null;
const run = retryOf ? await call('POST', `/internal/runs/${retryOf}/retry`) : await call('POST', '/internal/extractions', { source_document_id: up.body.id, settings });
console.log(`${retryOf ? 'retry of ' + retryOf : 'start'}: HTTP ${run.status}, run ${run.body.id}, status ${run.body.status}`);
let seen = '';
for (;;) {
  const r = (await call('GET', `/internal/runs/${run.body.id}`)).body;
  const ex = r.stages.find((s) => s.stage === 'extract');
  const line = `status=${r.status} extract=${ex?.status} chunk=${ex?.details?.chunks ? `${ex.details.chunks.done}/${ex.details.chunks.total} (reused ${ex.details.chunks.reused})` : '-'}`;
  if (line !== seen) console.log(new Date().toISOString().slice(11, 19), line);
  seen = line;
  if (['review', 'failed', 'cancelled'].includes(r.status)) {
    console.log('\n--- stages');
    for (const s of r.stages) {
      const d = { ...s.details }; delete d.calls; delete d.flags; if (d.prefilter) d.prefilter = { ...d.prefilter, by_sheet: Object.keys(d.prefilter.by_sheet).length + ' sheets (see log)' };
      console.log(`${s.stage}: ${s.status}`, JSON.stringify(d));
    }
    console.log(`\n--- error_summary: ${r.error_summary}`);
    const logs = (await call('GET', `/internal/runs/${run.body.id}/logs?limit=500`)).body;
    console.log('\n--- stage log');
    for (const l of logs.items ?? logs.logs ?? logs) console.log(`[${l.stage}] ${l.level}: ${l.message}`);
    console.log('\nRUN_ID=' + run.body.id);
    break;
  }
  await sleep(1000);
}
