import { describe, expect, it } from 'vitest';
import { decodeUpload, MAX_UPLOAD_BYTES } from '../src/review/uploads.js';
import { mergeSnapshot, runSnapshot } from '../src/review/settings.js';
import { RunSettingsBody } from '../src/review/extractions.controller.js';

// A Windows-1252 semicolon CSV of ~10.7 MB, like the ADEME Base Carbone export (not valid UTF-8).
const ademe = () => {
  const row = Buffer.from(
    'Elément;34052;Transport aérien;kgCO2e/passager.km;0,187\r\n',
    'latin1',
  );
  return Buffer.concat(Array.from({ length: 190_000 }, () => row));
};

describe('large source uploads (spec 005)', () => {
  it('default upload limit admits a 10 MB real methodology file', () => {
    expect(MAX_UPLOAD_BYTES()).toBeGreaterThanOrEqual(25 * 1024 * 1024);
    const data = ademe();
    expect(data.length).toBeGreaterThan(10 * 1024 * 1024);
    const out = decodeUpload('csv', data.toString('base64'));
    expect(out.length).toBe(data.length);
  });

  it('still refuses binary content as csv and files over the limit', () => {
    expect(() =>
      decodeUpload('csv', Buffer.from('a;b\0c').toString('base64')),
    ).toThrow(/does not look like a csv/);
    process.env.MAX_UPLOAD_BYTES = '10';
    try {
      expect(() =>
        decodeUpload('csv', Buffer.alloc(11, 97).toString('base64')),
      ).toThrow(/exceeds 10 bytes/);
    } finally {
      delete process.env.MAX_UPLOAD_BYTES;
    }
  });

  it('html must still be UTF-8', () => {
    expect(() =>
      decodeUpload('html', Buffer.from([0xe9, 0x41]).toString('base64')),
    ).toThrow(/does not look like a html/);
  });

  it('run settings accept per-run topic keywords and limits, and reruns keep them', async () => {
    const body = RunSettingsBody.parse({
      topic_keywords: ['ferry', 'ferries'],
      max_chunks: 10,
    });
    expect(() => RunSettingsBody.parse({ max_chunks: 0 })).toThrow();
    const q = { query: async () => ({ rows: [] }) };
    const snap = await runSnapshot(q as never, body);
    expect(snap).toMatchObject({
      topic_keywords: ['ferry', 'ferries'],
      max_chunks: 10,
    });
    expect(await runSnapshot(q as never, {})).not.toHaveProperty(
      'topic_keywords',
    );
    expect(mergeSnapshot(snap, { max_chunks: 20 })).toMatchObject({
      topic_keywords: ['ferry', 'ferries'],
      max_chunks: 20,
    });
  });
});
