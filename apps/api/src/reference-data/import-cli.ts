import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseAirportsCsv } from './airport-import.js';
import { insertAirportRelease } from './airport-store.js';
import { createPool } from '../common/db/db.js';

try {
  process.loadEnvFile(new URL('../../../../.env', import.meta.url));
} catch {
  // DATABASE_URL may come from the environment instead.
}

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const releaseFlag = args.indexOf('--release');
const release =
  releaseFlag >= 0
    ? args[releaseFlag + 1]
    : new Date().toISOString().slice(0, 10);
if (!file) {
  console.error('Usage: import-cli.ts <airports.csv> [--release YYYY-MM-DD]');
  process.exit(2);
}

const { airports, problems, checksum } = parseAirportsCsv(
  readFileSync(resolve(process.env.INIT_CWD ?? process.cwd(), file)),
);
if (problems.length) {
  console.error(
    `${problems.length} problem(s), nothing loaded:\n${problems.slice(0, 50).join('\n')}`,
  );
  process.exit(1);
}
const pool = createPool();
try {
  const { created } = await insertAirportRelease(
    pool,
    release,
    checksum,
    airports,
  );
  console.log(
    `${created ? 'Loaded' : 'Already loaded'} airports release ${release}: ${airports.length} airports, sha256 ${checksum}`,
  );
} finally {
  await pool.end();
}
