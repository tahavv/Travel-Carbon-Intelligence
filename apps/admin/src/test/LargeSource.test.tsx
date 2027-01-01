import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StagePanel } from '../components/StagePanel';
import { StageStepper } from '../components/StageStepper';
import { EXTRACTABLE, keywords } from '../pages/Sources';
import type { Stage } from '../types';

afterEach(cleanup);
const st = (stage: string, status: Stage['status'], details = {}): Stage => ({
  stage,
  status,
  started_at: null,
  ended_at: null,
  duration_ms: null,
  details,
});

describe('large sources in the console', () => {
  it('allows csv for extraction and parses topic keywords', () => {
    expect(EXTRACTABLE).toEqual(['pdf', 'xlsx', 'csv']);
    expect(keywords(' flight, avion ,, aérien ')).toEqual([
      'flight',
      'avion',
      'aérien',
    ]);
    expect(keywords('')).toEqual([]);
  });

  it('shows pre-filter stats and the estimate after the parse stage', () => {
    render(
      <StagePanel
        runId="r"
        stage={st('parse', 'succeeded', {
          blocks: 1514,
          ocr_pages: 0,
          chunks: 17,
          chunk_token_budget: 12000,
          estimated_tokens: 198488,
          estimated_calls: 17,
          prefilter: {
            topic: 'air-travel',
            total: 1514,
            kept: 774,
            dropped: 740,
            by_sheet: { FE_Transport: { kept: 774, dropped: 625 } },
            by_rule: { 'kept:keyword:avion': 774 },
          },
        })}
      />,
    );
    const box = screen.getByTestId('prefilter');
    expect(box.textContent).toContain('kept 774 of 1514 blocks');
    expect(box.textContent).toContain('198,488');
    expect(screen.getByText('FE_Transport')).toBeTruthy();
  });

  it('shows chunk progress and estimated vs actual tokens while extracting', () => {
    const d = {
      chunks: { total: 17, done: 5, reused: 2 },
      estimated_tokens: 198488,
      actual_tokens: { input_tokens: 61000, output_tokens: 4000 },
    };
    render(
      <>
        <StageStepper
          stages={[st('extract', 'running', d)]}
          selected={null}
          onSelect={() => {}}
        />
        <StagePanel runId="r" stage={st('extract', 'running', d)} />
      </>,
    );
    expect(screen.getByText(/chunk 5\/17/)).toBeTruthy();
    const p = screen.getByTestId('chunk-progress').textContent;
    expect(p).toContain('(2 reused)');
    expect(p).toContain('actual 61,000 in / 4,000 out');
  });

  it('says so when the provider reports no usage', () => {
    render(
      <StagePanel
        runId="r"
        stage={st('extract', 'succeeded', {
          chunks: { total: 1, done: 1, reused: 0 },
          estimated_tokens: 900,
          actual_tokens: null,
        })}
      />,
    );
    expect(screen.getByTestId('chunk-progress').textContent).toContain(
      'actual not reported',
    );
  });
});
