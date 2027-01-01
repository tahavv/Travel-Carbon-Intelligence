import { afterEach, describe, expect, it } from 'vitest';
import { redact, redactJson } from '../src/review/redact.js';

describe('redact', () => {
  afterEach(() => {
    delete process.env.INTERNAL_API_TOKEN;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_CROSSCHECK_API_KEY;
  });

  it.each([
    ['Authorization: Basic abc123', 'abc123'],
    ['x-api-key: KEYVALUE99', 'KEYVALUE99'],
    ['x-internal-token=tok-secret-1', 'tok-secret-1'],
    ['sent with Bearer eyJhbGciOi.abc-def', 'eyJhbGciOi'],
    ['key sk-abcdefghij1234', 'sk-abcdefghij1234'],
    ['key sk-ant-api03-ABCDEFGH_ij', 'sk-ant-api03'],
  ])('masks %s', (input, secret) => {
    const out = redact(input);
    expect(out).not.toContain(secret);
    expect(out).toContain('[redacted]');
  });

  it('masks literal secret env values anywhere', () => {
    process.env.INTERNAL_API_TOKEN = 'internal-literal-1';
    process.env.LLM_API_KEY = 'llm-literal-2';
    process.env.LLM_CROSSCHECK_API_KEY = 'cross-literal-3';
    const out = redact(
      'a internal-literal-1 b llm-literal-2 c cross-literal-3',
    );
    expect(out).toBe('a [redacted] b [redacted] c [redacted]');
  });

  it('keeps Date values (timestamps from the database) intact', () => {
    const d = new Date('2027-01-01T10:00:00Z');
    expect(JSON.stringify(redactJson({ at: d }))).toBe(
      '{"at":"2027-01-01T10:00:00.000Z"}',
    );
  });

  it('leaves ordinary text alone', () => {
    expect(redact('parsed 42 blocks on page 3')).toBe(
      'parsed 42 blocks on page 3',
    );
  });

  it('redacts a secret env value embedded in JSON and header keys', () => {
    process.env.LLM_API_KEY = 'llm-literal-2';
    const out = redactJson({
      headers: { Authorization: 'Bearer zzz', 'X-Api-Key': 'k' },
      user: 'prompt mentions llm-literal-2 here',
      n: 3,
      list: ['sk-abcdefghij1234'],
    });
    expect(JSON.stringify(out)).not.toMatch(/llm-literal-2|zzz|sk-abc/);
    expect(out.headers.Authorization).toBe('[redacted]');
    expect(out.n).toBe(3);
  });
});
