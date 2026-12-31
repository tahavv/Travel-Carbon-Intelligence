import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeLock } from './immutability.js';
import { validateManifests, validateRegistry } from './validate.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const [command, registryArg, manifestsArg] = process.argv.slice(2);
const registry = resolve(registryArg ?? resolve(repoRoot, 'registry'));
const manifests = resolve(
  manifestsArg ?? resolve(repoRoot, 'sources/manifests'),
);

if (command === 'lock') {
  const lock = writeLock(registry);
  console.log(
    `Lock updated: ${Object.keys(lock).length} published release(s).`,
  );
} else if (command === 'check') {
  const problems = [
    ...validateRegistry(registry),
    ...validateManifests(manifests),
  ];
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('Registry and manifests are valid.');
} else {
  console.error('Usage: cli.ts check|lock [registryDir] [manifestsDir]');
  process.exit(2);
}
