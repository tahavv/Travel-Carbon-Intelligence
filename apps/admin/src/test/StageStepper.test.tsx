import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StageStepper } from '../components/StageStepper';
import type { Stage } from '../types';

afterEach(cleanup);
const mk = (
  stage: string,
  status: Stage['status'],
  ms: number | null = null,
): Stage => ({
  stage,
  status,
  started_at: null,
  ended_at: null,
  duration_ms: ms,
  details: {},
});
const NAMES = [
  'upload',
  'parse',
  'extract',
  'validate',
  'draft',
  'review',
  'publish',
];

describe('StageStepper', () => {
  it('shows all 7 stages with the status the API gave, and durations', () => {
    const stages = [
      mk('upload', 'succeeded', 40),
      mk('parse', 'succeeded', 1500),
      mk('extract', 'running'),
      mk('validate', 'waiting'),
      mk('draft', 'waiting'),
      mk('review', 'waiting'),
      mk('publish', 'waiting'),
    ];
    const { container } = render(
      <StageStepper
        stages={stages}
        selected="extract"
        onSelect={() => undefined}
      />,
    );
    const items = [...container.querySelectorAll('li')];
    expect(items.map((li) => li.querySelector('.name')!.textContent)).toEqual(
      NAMES,
    );
    expect(items.map((li) => li.getAttribute('data-status'))).toEqual([
      'succeeded',
      'succeeded',
      'running',
      'waiting',
      'waiting',
      'waiting',
      'waiting',
    ]);
    expect(items[1]!.textContent).toContain('1.5 s');
    expect(items[0]!.textContent).toContain('40 ms');
    expect(items[2]!.className).toContain('selected');
  });

  it('after a failure the failed stage is marked and the later ones show as skipped', () => {
    const stages = [
      mk('upload', 'succeeded'),
      mk('parse', 'succeeded'),
      mk('extract', 'failed'),
      mk('validate', 'skipped'),
      mk('draft', 'skipped'),
      mk('review', 'skipped'),
      mk('publish', 'skipped'),
    ];
    const { container } = render(
      <StageStepper
        stages={stages}
        selected={null}
        onSelect={() => undefined}
      />,
    );
    const by = Object.fromEntries(
      [...container.querySelectorAll('li')].map((li) => [
        li.querySelector('.name')!.textContent,
        li.getAttribute('data-status'),
      ]),
    );
    expect(by).toMatchObject({
      extract: 'failed',
      validate: 'skipped',
      draft: 'skipped',
      review: 'skipped',
      publish: 'skipped',
    });
    expect(screen.getByText('extract').parentElement!.textContent).toContain(
      'failed',
    );
  });

  it('selecting a stage reports its name', () => {
    const onSelect = vi.fn();
    render(
      <StageStepper
        stages={NAMES.map((n) => mk(n, 'waiting'))}
        selected={null}
        onSelect={onSelect}
      />,
    );
    fireEvent.click(screen.getByText('validate'));
    expect(onSelect).toHaveBeenCalledWith('validate');
  });
});
