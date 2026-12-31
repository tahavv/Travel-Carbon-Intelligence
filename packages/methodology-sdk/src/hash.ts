import { createHash } from 'node:crypto';

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return value;
}

// Hash of the release content with the lifecycle `status` excluded, so deprecating or withdrawing a
// published release does not change its identity. Key order and line endings do not matter.
export function hashRelease(release: Record<string, unknown>): string {
  const { status: _status, ...content } = release;
  return (
    'sha256:' +
    createHash('sha256')
      .update(JSON.stringify(canonical(content)))
      .digest('hex')
  );
}
