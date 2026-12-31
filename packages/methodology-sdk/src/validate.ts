import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { checkImmutability } from './immutability.js';
import { scanRegistry } from './registry-files.js';
import {
  findPlaceholders,
  validateManifest,
  validateRelease,
} from './schemas.js';

export function validateRegistry(root: string): string[] {
  const problems: string[] = [];
  for (const f of scanRegistry(root)) {
    if (f.parseError || !f.data) {
      problems.push(`${f.path}: cannot parse (${f.parseError})`);
      continue;
    }
    const errs = validateRelease(f.data);
    if (errs.length) {
      problems.push(...errs.map((e) => `${f.path}: ${e}`));
      continue;
    }
    const d = f.data as {
      activity_type: string;
      methodology_id: string;
      release: string;
      status: string;
    };
    if (
      d.activity_type !== f.activityDir ||
      d.methodology_id !== f.methodologyDir ||
      String(d.release) !== f.releaseFile
    )
      problems.push(
        `${f.path}: path must be ${d.activity_type}/${d.methodology_id}/${d.release}.yaml`,
      );
    if (['approved', 'deprecated', 'withdrawn'].includes(d.status)) {
      const lic = (f.data.license as { review_status: string }).review_status;
      if (lic !== 'approved' && lic !== 'restricted')
        problems.push(
          `${f.path}: published release needs license review_status approved or restricted (is ${lic})`,
        );
      problems.push(
        ...findPlaceholders(f.data).map(
          (p) => `${f.path}: placeholder in published release at ${p}`,
        ),
      );
    }
  }
  problems.push(...checkImmutability(root));
  return problems;
}

export function validateManifests(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const problems: string[] = [];
  for (const name of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n))) {
    try {
      problems.push(
        ...validateManifest(parse(readFileSync(join(dir, name), 'utf8'))).map(
          (e) => `${name}: ${e}`,
        ),
      );
    } catch (e) {
      problems.push(`${name}: cannot parse (${(e as Error).message})`);
    }
  }
  return problems;
}
