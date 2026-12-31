import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { writeLock } from '@travel-emissions/methodology-sdk';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { ApiError } from '../src/common/errors.js';
import { AirportResolver } from '../src/reference-data/airport-resolver.js';
import { AIRPORTS } from '../src/reference-data/airports.controller.js';
import { REGISTRY } from '../src/methodologies/methodologies.controller.js';
import {
  loadRegistry,
  RegistryLoadError,
} from '../src/methodologies/registry-loader.js';
import { selectCalculableRelease } from '../src/methodologies/release-guard.js';

const fixtures = fileURLToPath(
  new URL('../../../packages/test-fixtures/', import.meta.url),
);
const temps: string[] = [];

function registryCopy(from = 'registry', lock = true): string {
  const dir = mkdtempSync(join(tmpdir(), 'reg-'));
  temps.push(dir);
  cpSync(join(fixtures, from), dir, { recursive: true });
  if (lock) writeLock(dir);
  return dir;
}
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('registry loader', () => {
  it('loads an approved release deterministically', () => {
    const root = registryCopy();
    const a = loadRegistry(root).get('sample-nonprod', '1.0');
    const b = loadRegistry(root).get('sample-nonprod', '1.0');
    expect(a?.release.status).toBe('approved');
    expect(a?.packageHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(a?.packageHash).toBe(b?.packageHash);
  });

  it('treats a missing registry directory as empty', () => {
    expect(
      loadRegistry(join(tmpdir(), 'does-not-exist')).methodologyIds(),
    ).toEqual([]);
  });

  it('fails on malformed packages', () => {
    expect(() =>
      loadRegistry(registryCopy('registry-malformed', false)),
    ).toThrow(RegistryLoadError);
  });

  it('fails when a published release has no lock entry', () => {
    expect(() => loadRegistry(registryCopy('registry', false))).toThrow(
      /no entry/,
    );
  });
});

describe('approved-only selection', () => {
  const registry = () => loadRegistry(registryCopy());
  const code = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return (e as ApiError).code;
    }
  };

  it('returns an approved release', () => {
    expect(
      selectCalculableRelease(registry(), 'sample-nonprod', '1.0').release
        .status,
    ).toBe('approved');
  });
  it('rejects a draft release', () => {
    expect(
      code(() =>
        selectCalculableRelease(registry(), 'sample-nonprod', '2.0-draft'),
      ),
    ).toBe('METHODOLOGY_NOT_APPROVED');
  });
  it('rejects a missing release and an unknown methodology', () => {
    expect(
      code(() => selectCalculableRelease(registry(), 'sample-nonprod', '9.9')),
    ).toBe('METHODOLOGY_VERSION_NOT_FOUND');
    expect(code(() => selectCalculableRelease(registry(), 'nope', '1.0'))).toBe(
      'UNKNOWN_METHODOLOGY',
    );
  });
});

describe('methodology endpoints', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AIRPORTS)
      .useValue(new AirportResolver([]))
      .overrideProvider(REGISTRY)
      .useValue(loadRegistry(registryCopy()))
      .compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(() => app.close());
  const get = (path: string) => request(app.getHttpServer()).get(path);

  it('lists methodologies with only visible releases', async () => {
    const { methodologies } = (await get('/v1/methodologies').expect(200)).body;
    expect(methodologies).toHaveLength(1);
    expect(methodologies[0]).toMatchObject({
      id: 'sample-nonprod',
      kind: 'internal',
      activity_type: 'flight',
    });
    expect(
      methodologies[0].releases.map((r: { version: string }) => r.version),
    ).toEqual(['1.0']);
  });

  it('filters by activity type', async () => {
    expect(
      (await get('/v1/methodologies?activity_type=rail').expect(200)).body
        .methodologies,
    ).toEqual([]);
  });

  it('returns detail, releases and release metadata with limitations', async () => {
    await get('/v1/methodologies/sample-nonprod').expect(200);
    expect(
      (await get('/v1/methodologies/sample-nonprod/releases').expect(200)).body
        .releases,
    ).toHaveLength(1);
    const r = (
      await get('/v1/methodologies/sample-nonprod/releases/1.0').expect(200)
    ).body;
    expect(r.limitations).toEqual(['Structural test fixture only.']);
    expect(r.boundaries.gas_basis).toBe('unknown');
  });

  it('never exposes a draft release or an unknown methodology', async () => {
    await get('/v1/methodologies/sample-nonprod/releases/2.0-draft').expect(
      404,
    );
    const res = await get('/v1/methodologies/nope').expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });
});

try {
  process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));
} catch {
  // CI provides DATABASE_URL directly.
}

describe.skipIf(!process.env.DATABASE_URL)(
  'registry tables (constraints)',
  () => {
    const insertMethodology = `INSERT INTO methodologies (key, name, activity_type, kind, publisher)
    VALUES ('t-' || gen_random_uuid(), 'T', 'flight', 'internal', 'P') RETURNING id`;
    const release = (status: string, extra = '') =>
      `INSERT INTO methodology_releases (methodology_id, release, implementation_key, implementation_version,
       registry_path, package_hash, status, license_review_status ${extra ? ', approved_at, approved_by' : ''})
     VALUES ($1, '1.0', 'k', '0', 'p', 'h', '${status}', 'approved' ${extra})`;

    async function inTransaction(fn: (c: pg.Client) => Promise<void>) {
      const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await c.connect();
      try {
        await c.query('BEGIN');
        await fn(c);
      } finally {
        await c.query('ROLLBACK');
        await c.end();
      }
    }

    it('requires approval metadata for an approved release', async () => {
      await inTransaction(async (c) => {
        const { id } = (await c.query(insertMethodology)).rows[0];
        await c.query('SAVEPOINT s');
        await expect(c.query(release('approved'), [id])).rejects.toThrow(
          /approved_requires_approval/,
        );
        await c.query('ROLLBACK TO s');
        await c.query(release('approved', ", now(), 'reviewer'"), [id]);
      });
    });

    it('rejects an unknown status and a duplicate release', async () => {
      await inTransaction(async (c) => {
        const { id } = (await c.query(insertMethodology)).rows[0];
        await c.query('SAVEPOINT s');
        await expect(c.query(release('published'), [id])).rejects.toThrow(
          /check constraint/,
        );
        await c.query('ROLLBACK TO s');
        await c.query(release('draft'), [id]);
        await expect(c.query(release('draft'), [id])).rejects.toThrow(
          /duplicate key/,
        );
      });
    });
  },
);
