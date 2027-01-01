/* global process, console, fetch */
// Registers a source file and (optionally) queues an extraction run for it.
// usage: INTERNAL_API_TOKEN=... node scripts/register-source.mjs <file> --publisher P --title T --type xlsx|pdf|csv|html [--queue]
// env:   API_URL (default http://localhost:3000). Token is also read from .env.
import { readFileSync, existsSync } from 'node:fs';
import { basename } from 'node:path';

if (!process.env.INTERNAL_API_TOKEN && existsSync('.env')) {
  const m = readFileSync('.env', 'utf8').match(/^INTERNAL_API_TOKEN=(.+)$/m);
  if (m) process.env.INTERNAL_API_TOKEN = m[1].trim();
}
const args = process.argv.slice(2);
const opt = (n) => args[args.indexOf(`--${n}`) + 1];
const file = args[0];
if (
  !file ||
  !opt('publisher') ||
  !opt('title') ||
  !opt('type') ||
  !process.env.INTERNAL_API_TOKEN
) {
  console.error(
    'usage: node scripts/register-source.mjs <file> --publisher P --title T --type xlsx|pdf|csv|html [--queue]\n' +
      'needs INTERNAL_API_TOKEN (env or .env)',
  );
  process.exit(1);
}
const base = process.env.API_URL ?? 'http://localhost:3000';
const headers = {
  'content-type': 'application/json',
  'x-internal-token': process.env.INTERNAL_API_TOKEN,
};
const call = async (path, body) => {
  const r = await fetch(base + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) {
    console.error(r.status, JSON.stringify(j));
    process.exit(1);
  }
  return j;
};
const src = await call('/internal/sources', {
  publisher: opt('publisher'),
  title: opt('title'),
  media_type: opt('type'),
  filename: basename(file).replace(/[^\w.-]/g, '_'),
  content_base64: readFileSync(file).toString('base64'),
});
console.log(
  `source ${src.id} (${src.created ? 'new' : 'already registered'}), licence: ${src.license_review_status}`,
);
if (args.includes('--queue')) {
  const run = await call('/internal/extractions', {
    source_document_id: src.id,
  });
  console.log(`queued extraction run ${run.id} (status ${run.status})`);
}
