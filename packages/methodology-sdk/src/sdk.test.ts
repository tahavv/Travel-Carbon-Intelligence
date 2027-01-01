import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkImmutability,
  hashRelease,
  renderMethodologyDocs,
  scanRegistry,
  validateManifests,
  validateRegistry,
  writeLock,
} from './index.js';

const fixtures = fileURLToPath(
  new URL('../../test-fixtures/', import.meta.url),
);

function tempRegistry(from = 'registry'): string {
  const dir = mkdtempSync(join(tmpdir(), 'registry-'));
  cpSync(join(fixtures, from), dir, { recursive: true });
  return dir;
}
const releasePath = (root: string, file = '1.0.yaml') =>
  join(root, 'flight/sample-nonprod', file);

describe('registry validation', () => {
  it('accepts the structural fixture once locked', () => {
    const root = tempRegistry();
    writeLock(root);
    expect(validateRegistry(root)).toEqual([]);
  });

  it('reports malformed packages', () => {
    const problems = validateRegistry(tempRegistry('registry-malformed'));
    expect(problems.some((p) => p.startsWith('flight/bad/1.0.yaml'))).toBe(
      true,
    );
  });

  it('rejects placeholder tokens in a published release', () => {
    const root = tempRegistry();
    const f = releasePath(root);
    writeFileSync(
      f,
      readFileSync(f, 'utf8').replace(
        'Structural test fixture only.',
        'TO_BE_CONFIRMED',
      ),
    );
    writeLock(root);
    expect(validateRegistry(root).join('\n')).toContain(
      'placeholder in published release',
    );
  });

  it('rejects a published release whose license review is not approved or restricted', () => {
    const root = tempRegistry();
    const f = releasePath(root);
    writeFileSync(
      f,
      readFileSync(f, 'utf8').replace(
        'review_status: restricted',
        'review_status: pending',
      ),
    );
    writeLock(root);
    expect(validateRegistry(root).join('\n')).toContain(
      'license review_status',
    );
  });

  it('requires the file path to match the release identity', () => {
    const root = tempRegistry();
    cpSync(releasePath(root, '2.0-draft.yaml'), releasePath(root, '9.9.yaml'));
    expect(validateRegistry(root).join('\n')).toContain(
      'path must be flight/sample-nonprod/2.0-draft.yaml',
    );
  });

  it('validates source manifests', () => {
    const dir = mkdtempSync(join(tmpdir(), 'manifests-'));
    writeFileSync(join(dir, 'bad.yaml'), 'source_id: x\n');
    expect(validateManifests(dir).length).toBeGreaterThan(0);
  });
});

describe('immutability', () => {
  it('flags a published release with no lock entry', () => {
    expect(checkImmutability(tempRegistry()).join('\n')).toContain('no entry');
  });

  it('flags content changed after publication but allows a status change', () => {
    const root = tempRegistry();
    writeLock(root);
    const f = releasePath(root);
    const original = readFileSync(f, 'utf8');

    writeFileSync(
      f,
      original.replace('status: approved', 'status: deprecated'),
    );
    expect(checkImmutability(root)).toEqual([]);

    writeFileSync(
      f,
      original.replace(
        'Structural test fixture only.',
        'Edited after publication.',
      ),
    );
    expect(checkImmutability(root).join('\n')).toContain(
      'content changed after publication',
    );
  });

  it('never rewrites an existing lock entry', () => {
    const root = tempRegistry();
    const first = writeLock(root);
    const f = releasePath(root);
    writeFileSync(
      f,
      readFileSync(f, 'utf8').replace(
        'Structural test fixture only.',
        'Edited.',
      ),
    );
    expect(writeLock(root)).toEqual(first);
  });
});

describe('hashRelease', () => {
  it('ignores key order and status, and changes with content', () => {
    const a = { x: 1, y: { b: 2, a: 1 }, status: 'approved' };
    expect(hashRelease(a)).toBe(
      hashRelease({ status: 'deprecated', y: { a: 1, b: 2 }, x: 1 }),
    );
    expect(hashRelease(a)).not.toBe(hashRelease({ ...a, x: 2 }));
  });
});

describe('generated methodology docs (T141)', () => {
  const root = fileURLToPath(new URL('../../../registry', import.meta.url));
  const docs = fileURLToPath(
    new URL('../../../docs/methodologies/', import.meta.url),
  );
  const pages = renderMethodologyDocs(root);
  it('lists every factor id and value of every approved release', () => {
    for (const f of scanRegistry(root)) {
      if (f.data?.status !== 'approved') continue;
      const page = pages[`${f.data.activity_type}-${f.data.methodology_id}.md`];
      for (const fac of f.data.factors as { id: string; value: number }[])
        expect(page).toContain(`| ${fac.id} | ${fac.value} |`);
    }
  });
  it('committed docs are up to date (run pnpm docs:methodologies)', () => {
    for (const [name, text] of Object.entries(pages))
      expect(readFileSync(docs + name, 'utf8')).toBe(text);
  });
});
