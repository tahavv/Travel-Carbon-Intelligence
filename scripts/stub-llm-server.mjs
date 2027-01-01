/* global process, console */
// STUB OpenAI-compatible server for testing the extraction flow without a real model.
// It is NOT a model: it reads the numbered blocks in the prompt and, for every row that has a
// "passenger.km" unit, copies the printed numbers (with RF: column E, without RF: column I).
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
  return { candidates: out };
}

createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    const user = body.messages?.find((m) => m.role === 'user')?.content ?? '';
    const reply = candidates(user);
    console.log(
      `request: ${user.length} chars -> ${reply.candidates.length} candidates`,
    );
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(reply) } }],
      }),
    );
  });
}).listen(port, () =>
  console.log(`STUB LLM (not a model) on http://localhost:${port}/v1`),
);
