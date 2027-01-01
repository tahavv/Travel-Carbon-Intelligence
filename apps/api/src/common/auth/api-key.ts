import { createHash, randomBytes } from 'node:crypto';

export const hashKey = (key: string) =>
  createHash('sha256').update(key).digest('hex');

export function newKey(): { key: string; prefix: string; hash: string } {
  const key = `tci_${randomBytes(32).toString('base64url')}`;
  return { key, prefix: key.slice(0, 12), hash: hashKey(key) };
}
