import { ApiError } from '../src/common/errors.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { FlightItem } from '@travel-emissions/contracts';
import { DispatcherService } from '../src/methodologies/dispatcher.service.js';
import {
  defaultRegistryPath,
  loadRegistry,
} from '../src/methodologies/registry-loader.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';

export interface GoldenCase {
  name: string;
  item: Pick<FlightItem, 'legs' | 'passengers' | 'cabin_class'>;
  factor_id: string;
  distance_km: number;
  expected_kg: number;
}
export interface Golden {
  derived: boolean;
  note: string;
  methodology: string;
  release: string;
  source_ref: { source_id: string };
  airports: ConstructorParameters<typeof AirportResolver>[0];
  cases: GoldenCase[];
}

export const golden = (name: string): Golden =>
  JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          `../../../packages/test-fixtures/golden/${name}.json`,
          import.meta.url,
        ),
      ),
      'utf8',
    ),
  );

export const registry = loadRegistry(defaultRegistryPath());

export function dispatcherFor(g: Golden): DispatcherService {
  return new DispatcherService(
    registry,
    new AirportResolver(g.airports, {
      id: 'fixture',
      release: 'fixture',
      checksum: 'fixture',
    }),
  );
}

export const flight = (
  id: string,
  methodology: { id: string; version?: string },
  rest: Partial<FlightItem> & Pick<FlightItem, 'legs'>,
): FlightItem => ({
  id,
  type: 'flight',
  methodology,
  passengers: 1,
  ...rest,
});

// In-memory ObjectStorage for tests: records puts and serves them back.
export function memoryStorage(seed: Record<string, Buffer | string> = {}) {
  const objects = new Map<string, Buffer>(
    Object.entries(seed).map(([k, v]) => [k, Buffer.from(v)]),
  );
  return {
    objects,
    put: async (k: string, d: Buffer) => void objects.set(k, d),
    get: async (k: string) => {
      const o = objects.get(k);
      if (!o) throw new ApiError(404, 'NOT_FOUND', 'Object not found');
      return o;
    },
  };
}

// Test app with the internal token, in-memory storage and no airports.
export async function createReviewApp(storage = memoryStorage()) {
  const { Test } = await import('@nestjs/testing');
  const { AppModule } = await import('../src/app.module.js');
  const { configureApp } = await import('../src/app.js');
  const { AIRPORTS } =
    await import('../src/reference-data/airports.controller.js');
  const { AirportResolver } =
    await import('../src/reference-data/airport-resolver.js');
  const { OBJECT_STORAGE } = await import('../src/review/object-storage.js');
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AIRPORTS)
    .useValue(new AirportResolver([]))
    .overrideProvider(OBJECT_STORAGE)
    .useValue(storage)
    .compile();
  const app = mod.createNestApplication();
  configureApp(app);
  await app.init();
  return { app, storage };
}

// Admin emails carry a per-file tag so parallel spec files never delete each other's admins.
export const TAG = Math.random().toString(36).slice(2, 8);
export const cleanupAdmins = (pool: import('pg').Pool) =>
  pool.query('DELETE FROM admin_users WHERE email LIKE $1', [
    `%-${TAG}@t003.test`,
  ]);

// Creates an admin and logs in; returns the cookie header to send.
export async function adminLogin(
  app: import('@nestjs/common').INestApplication,
  pool: import('pg').Pool,
  name: string,
) {
  const { hashPassword } = await import('../src/admin/admin-session.js');
  const { default: request } = await import('supertest');
  const email = `${name.toLowerCase().replace(/\W+/g, '-')}-${TAG}@t003.test`;
  await pool.query(
    'INSERT INTO admin_users (email, display_name, password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING',
    [email, name, await hashPassword('correct horse battery')],
  );
  const res = await request(app.getHttpServer())
    .post('/admin/auth/login')
    .send({ email, password: 'correct horse battery' });
  return {
    email,
    cookie: (res.headers['set-cookie'] as unknown as string[])[0]!.split(
      ';',
    )[0]!,
  };
}

// Removes everything a test created under one source title (runs, decisions, audit rows).
export async function cleanupTitle(pool: import('pg').Pool, title: string) {
  const runs = `SELECT id FROM extraction_runs WHERE source_document_id IN (SELECT id FROM source_documents WHERE title = $1)`;
  await pool.query(
    `UPDATE extraction_runs SET parent_run_id = NULL WHERE id IN (${runs})`,
    [title],
  );
  await pool.query(
    `DELETE FROM review_decisions WHERE extraction_run_id IN (${runs})`,
    [title],
  );
  await pool.query(`DELETE FROM extraction_runs WHERE id IN (${runs})`, [
    title,
  ]);
  await pool.query(
    `DELETE FROM admin_audit_log WHERE object_id IN (SELECT id::text FROM source_documents WHERE title = $1) OR details->>'title' = $1`,
    [title],
  );
  await pool.query('DELETE FROM source_documents WHERE title = $1', [title]);
}

export const csvSource = (title: string, n = 'a', extra: object = {}) => ({
  publisher: 'P',
  title,
  media_type: 'csv',
  filename: `${n}.csv`,
  content_base64: Buffer.from(`data ${title} ${n}`).toString('base64'),
  ...extra,
});

export const cand = (id: string, extra: Record<string, unknown> = {}) => ({
  candidate_id: id,
  kind: 'factor',
  value: 0.1,
  unit: 'kgCO2e/passenger.km',
  meaning: `meaning ${id}`,
  conditions: { cabin: 'economy' },
  inferred: false,
  evidence: [{ source_id: 's', sheet: 'S', row: 1, excerpt: 'x' }],
  ...extra,
});

// Inserts a run in a given status with an optional stored draft (served by the in-memory storage).
export async function seedRun(
  pool: import('pg').Pool,
  storage: ReturnType<typeof memoryStorage>,
  sourceId: string,
  opts: {
    status?: string;
    candidates?: object[];
    flags?: object[];
    settings?: object;
  } = {},
) {
  const { randomUUID } = await import('node:crypto');
  const id = randomUUID();
  const out = opts.candidates ? `extractions/${id}/draft.json` : null;
  if (out)
    storage.objects.set(
      out,
      Buffer.from(
        JSON.stringify({ draft: { candidates: opts.candidates }, package: {} }),
      ),
    );
  await pool.query(
    `INSERT INTO extraction_runs (id, source_document_id, status, output_object_key, validation_flags, settings, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,'seed')`,
    [
      id,
      sourceId,
      opts.status ?? 'review',
      out,
      JSON.stringify(opts.flags ?? []),
      JSON.stringify(
        opts.settings ?? {
          model: 'stub-model',
          prompt_version: 'v1',
          ocr_enabled: false,
        },
      ),
    ],
  );
  return id;
}
