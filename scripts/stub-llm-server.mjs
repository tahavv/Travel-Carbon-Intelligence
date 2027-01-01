/* global process, console, setTimeout */
// STUB OpenAI-compatible server for testing the extraction flow without a real model.
// It is NOT a model: it reads the numbered blocks in the prompt and, for every row that has a
// "passenger.km" unit, copies the printed numbers (with RF: column E, without RF: column I); for the ADEME
// Base Carbone layout it copies the per-passager.km totals.
// usage: node scripts/stub-llm-server.mjs [port=11500]
// then:  LLM_PROVIDER=openai LLM_BASE_URL=http://localhost:11500/v1 LLM_MODEL=stub   (no API key needed)
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 11500);
const cell = (text, col) =>
  text.match(new RegExp(`(?:^|\\| )${col}: ([^|]*)`))?.[1]?.trim();

function candidates(user) {
  const blocks = [
    ...user
      .split('Return ONLY a JSON object')[0]
      .matchAll(/^\[(\d+)\] (.*)$/gm),
  ].map((m) => ({
    id: Number(m[1]),
    text: m[2],
  }));
  const header = blocks.find((b) => cell(b.text, 'A') === 'Activity');
  const rfRow = blocks.find(
    (b) => /With RF/.test(b.text) && /Without RF/.test(b.text),
  );
  const out = [];
  let haul = null;
  for (const b of blocks) {
    if (cell(b.text, 'D') !== 'passenger.km') continue;
    haul = cell(b.text, 'B') ?? haul;
    const cls = cell(b.text, 'C');
    for (const [col, rf] of [
      ['E', true],
      ['I', false],
    ]) {
      const v = Number(cell(b.text, col));
      if (!Number.isFinite(v)) continue;
      out.push({
        kind: 'factor',
        value: v,
        unit: 'kg CO2e per passenger.km',
        meaning: `STUB: ${rf ? 'with' : 'without'} radiative forcing`,
        conditions: { haul, class: cls, radiative_forcing: rf },
        inferred: false,
        extraction_confidence: 0.5,
        evidence_block_ids: [rfRow?.id, header?.id, b.id].filter(
          (x) => x !== undefined,
        ),
      });
    }
  }
  return { candidates: [...out, ...ademe(blocks)] };
}

// ADEME Base Carbone layout (CSV or the changelog sheet): the header row names the columns; every row whose
// unit (column S) is per passager.km yields its "Total poste non décomposé" value, as printed.
function ademe(blocks) {
  const header = blocks.find((b) => cell(b.text, 'A') === 'Type Ligne');
  if (!header) return [];
  const col = (name) =>
    [...header.text.matchAll(/(?:^|\| )([A-Z]+): ([^|]*)/g)].find(
      (m) => m[2].trim() === name,
    )?.[1];
  const total = col('Total poste non décomposé');
  const post = col('Nom poste français');
  if (!total) return [];
  const out = [];
  for (const b of blocks) {
    if (b === header || !/passager\.km/.test(cell(b.text, 'S') ?? '')) continue;
    const v = Number((cell(b.text, total) ?? '').replace(',', '.'));
    if (!Number.isFinite(v) || cell(b.text, total) === undefined) continue;
    out.push({
      kind: 'factor',
      value: v,
      unit: 'kgCO2e/passager.km',
      meaning: `STUB: ${cell(b.text, 'F') ?? ''}`,
      conditions: {
        id: cell(b.text, 'B'),
        line: cell(b.text, 'A'),
        name: cell(b.text, 'F'),
        attribute: cell(b.text, 'I') ?? null,
        boundary: cell(b.text, 'L') ?? null,
        post: post ? (cell(b.text, post) ?? null) : null,
        status: cell(b.text, 'E') ?? null,
      },
      inferred: false,
      extraction_confidence: 0.5,
      evidence_block_ids: [header.id, b.id],
    });
  }
  return out;
}

// Test knobs for the resume proof: STUB_FAIL_AFTER=N answers HTTP 500 from request N+1 on;
// STUB_DELAY_MS=ms slows every answer (so a worker can be killed mid-run).
const failAfter = Number(process.env.STUB_FAIL_AFTER ?? 0);
const delay = Number(process.env.STUB_DELAY_MS ?? 0);
let served = 0;

createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    const user = body.messages?.find((m) => m.role === 'user')?.content ?? '';
    const reply = candidates(user);
    served += 1;
    console.log(
      `request ${served}: ${user.length} chars -> ${reply.candidates.length} candidates`,
    );
    setTimeout(() => {
      if (failAfter && served > failAfter) {
        res.statusCode = 500;
        return res.end('stub: simulated provider outage');
      }
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(reply) } }],
          usage: {
            prompt_tokens: Math.ceil(user.length / 4),
            completion_tokens: Math.ceil(JSON.stringify(reply).length / 4),
          },
        }),
      );
    }, delay);
  });
}).listen(port, () =>
  console.log(`STUB LLM (not a model) on http://localhost:${port}/v1`),
);
