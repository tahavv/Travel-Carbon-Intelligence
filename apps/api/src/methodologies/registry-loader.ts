import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  hashRelease,
  readLock,
  scanRegistry,
  validateRegistry,
  type RegistryRelease,
} from '@travel-emissions/methodology-sdk';

export interface LoadedRelease {
  release: RegistryRelease;
  packageHash: string;
}

export class RegistryLoadError extends Error {
  constructor(readonly problems: string[]) {
    super(`Registry failed validation:\n${problems.join('\n')}`);
  }
}

// In-memory, read-only view of the registry. Built once, so repeated lookups are deterministic.
export class Registry {
  private readonly byMethodology = new Map<
    string,
    Map<string, LoadedRelease>
  >();

  constructor(releases: LoadedRelease[]) {
    for (const l of releases) {
      const m = this.byMethodology.get(l.release.methodology_id) ?? new Map();
      m.set(String(l.release.release), l);
      this.byMethodology.set(l.release.methodology_id, m);
    }
  }

  hasMethodology(id: string): boolean {
    return this.byMethodology.has(id);
  }

  releases(id: string): LoadedRelease[] {
    return [...(this.byMethodology.get(id)?.values() ?? [])];
  }

  get(id: string, version: string): LoadedRelease | undefined {
    return this.byMethodology.get(id)?.get(version);
  }

  methodologyIds(): string[] {
    return [...this.byMethodology.keys()].sort();
  }
}

// Fails on any schema, identity, placeholder, license or immutability problem, and on any
// published release whose content hash differs from the one recorded when it was published.
export function loadRegistry(root: string): Registry {
  const problems = validateRegistry(root);
  if (problems.length) throw new RegistryLoadError(problems);
  const lock = readLock(root);
  const releases: LoadedRelease[] = [];
  for (const f of scanRegistry(root)) {
    const release = f.data as unknown as RegistryRelease;
    const packageHash = hashRelease(f.data as Record<string, unknown>);
    const key = `${release.activity_type}/${release.methodology_id}/${release.release}`;
    if (lock[key] && lock[key] !== packageHash)
      throw new RegistryLoadError([`${f.path}: hash differs from lock`]);
    releases.push({ release, packageHash });
  }
  return new Registry(releases);
}

export function defaultRegistryPath(): string {
  if (process.env.REGISTRY_PATH) return resolve(process.env.REGISTRY_PATH);
  let dir = process.cwd();
  while (!existsSync(join(dir, 'pnpm-workspace.yaml')) && dirname(dir) !== dir)
    dir = dirname(dir);
  return join(dir, 'registry');
}
