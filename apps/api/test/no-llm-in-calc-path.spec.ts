import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });

describe('calculation path stays free of LLM and extraction code', () => {
  it.each(['calculations', 'methodologies', 'reference-data', 'audit'])(
    '%s',
    (d) => {
      for (const f of files(join(src, d)))
        expect(readFileSync(f, 'utf8'), f).not.toMatch(
          /anthropic|openai|@google\/generative|langchain|extraction/i,
        );
    },
  );
});
