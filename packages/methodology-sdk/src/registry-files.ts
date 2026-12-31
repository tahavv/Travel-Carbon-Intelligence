import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from 'yaml';

export interface RegistryFile {
  path: string; // relative to the registry root, forward slashes
  activityDir: string;
  methodologyDir: string;
  releaseFile: string; // file name without extension
  data?: Record<string, unknown>;
  parseError?: string;
}

const isPackage = (name: string) => /\.(ya?ml|json)$/.test(name);

// Layout: <root>/<activity>/<methodology>/<release>.yaml (the schema dir and lock file are skipped).
export function scanRegistry(root: string): RegistryFile[] {
  if (!existsSync(root)) return [];
  const files: RegistryFile[] = [];
  for (const activity of readdirSync(root, { withFileTypes: true })) {
    if (!activity.isDirectory() || activity.name === 'schema') continue;
    for (const method of readdirSync(join(root, activity.name), {
      withFileTypes: true,
    })) {
      if (!method.isDirectory()) continue;
      for (const file of readdirSync(join(root, activity.name, method.name))) {
        if (!isPackage(file)) continue;
        const full = join(root, activity.name, method.name, file);
        const entry: RegistryFile = {
          path: relative(root, full).replaceAll('\\', '/'),
          activityDir: activity.name,
          methodologyDir: method.name,
          releaseFile: file.replace(/\.[^.]+$/, ''),
        };
        try {
          entry.data = parse(readFileSync(full, 'utf8')) as Record<
            string,
            unknown
          >;
        } catch (e) {
          entry.parseError = (e as Error).message;
        }
        files.push(entry);
      }
    }
  }
  return files;
}
