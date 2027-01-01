import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generate } from '../scripts/generate.js';
import { ApiClientError, EmissionsClient } from '../src/index.js';

const seen: { url: string; init: RequestInit }[] = [];
const fake = (status: number, body: unknown) =>
  (async (url: URL, init: RequestInit) => {
    seen.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
const client = (status: number, body: unknown) =>
  new EmissionsClient({
    baseUrl: 'http://x',
    apiKey: 'k',
    fetch: fake(status, body),
  });

describe('sdk', () => {
  it('generated operation table matches the API OpenAPI document', () => {
    const file = readFileSync(
      new URL('../src/operations.generated.ts', import.meta.url),
      'utf8',
    );
    expect(file).toBe(generate());
  });
  it('posts a calculation with the bearer key', async () => {
    const res = { calculation_id: 'c', status: 'success', items: [] };
    const out = await client(200, res).createCalculation({ items: [{}] });
    expect(out).toEqual(res);
    expect(seen.at(-1)?.url).toBe('http://x/v1/calculations');
    expect(seen.at(-1)?.init.method).toBe('POST');
    expect(seen.at(-1)?.init.headers).toMatchObject({
      authorization: 'Bearer k',
    });
  });
  it('fills path params and query for getCalculation', async () => {
    await client(200, {}).getCalculation('abc', true);
    expect(seen.at(-1)?.url).toBe(
      'http://x/v1/calculations/abc?include_audit=true',
    );
  });
  it('throws ApiClientError carrying the API error code', async () => {
    const err = await client(400, { code: 'INVALID_INPUT', message: 'bad' })
      .createCalculation({ items: [] })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).error.code).toBe('INVALID_INPUT');
    expect((err as ApiClientError).status).toBe(400);
  });
});
