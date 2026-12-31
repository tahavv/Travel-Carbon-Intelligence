import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashRelease } from './hash.js';
import { scanRegistry } from './registry-files.js';

export const LOCK_FILE = 'PUBLISHED.lock.json';
export type Lock = Record<string, string>; // "<activity>/<methodology>/<release>" -> hash

const key = (activity: string, methodology: string, release: string) =>
  `${activity}/${methodology}/${release}`;
const isPublished = (status: unknown) =>
  status === 'approved' || status === 'deprecated' || status === 'withdrawn';

export function readLock(root: string): Lock {
  const file = join(root, LOCK_FILE);
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as Lock)
    : {};
}

// Adds entries for published releases that have none. Existing entries are never rewritten.
export function writeLock(root: string): Lock {
  const lock = readLock(root);
  for (const f of scanRegistry(root)) {
    const d = f.data;
    if (!d || !isPublished(d.status)) continue;
    const k = key(
      String(d.activity_type),
      String(d.methodology_id),
      String(d.release),
    );
    lock[k] ??= hashRelease(d);
  }
  const sorted = Object.fromEntries(
    Object.entries(lock).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  writeFileSync(join(root, LOCK_FILE), JSON.stringify(sorted, null, 2) + '\n');
  return sorted;
}

export function checkImmutability(root: string): string[] {
  const lock = readLock(root);
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const f of scanRegistry(root)) {
    const d = f.data;
    if (!d) continue;
    const k = key(
      String(d.activity_type),
      String(d.methodology_id),
      String(d.release),
    );
    if (!isPublished(d.status)) {
      if (lock[k])
        problems.push(
          `${f.path}: locked release is no longer published (status ${String(d.status)})`,
        );
      continue;
    }
    seen.add(k);
    if (!lock[k])
      problems.push(
        `${f.path}: published release has no entry in ${LOCK_FILE}`,
      );
    else if (lock[k] !== hashRelease(d))
      problems.push(
        `${f.path}: content changed after publication; create a new release`,
      );
  }
  for (const k of Object.keys(lock))
    if (!seen.has(k))
      problems.push(`${LOCK_FILE}: ${k} has no published release file`);
  return problems;
}
