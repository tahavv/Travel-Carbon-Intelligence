import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ValueRow } from '../components/ValueRow';
import type { ValueDecision, ValueItem } from '../types';

afterEach(cleanup);
const item = (decision: ValueDecision | null = null): ValueItem => ({
  candidate_id: 'c1',
  kind: 'factor',
  value: 0.07435,
  unit: 'kgCO2e/passenger.km',
  meaning: 'economy short-haul',
  conditions: { cabin: 'economy' },
  evidence: [{ sheet: 'Air', row: 7, excerpt: 'Economy 0.07435' }],
  flags: [
    {
      code: 'OUT_OF_RANGE',
      severity: 'warning',
      message: 'high for this mode',
    },
  ],
  decision,
});
const table = (ui: React.ReactElement) =>
  render(
    <table>
      <tbody>{ui}</tbody>
    </table>,
  );

describe('ValueRow', () => {
  it('shows the value, evidence, flag reason and offers only accept / reject / unknown (no value input)', () => {
    table(<ValueRow item={item()} onDecide={() => undefined} />);
    expect(screen.getByText('0.07435')).toBeTruthy();
    expect(screen.getByText(/Air row 7/)).toBeTruthy();
    expect(screen.getByText(/OUT_OF_RANGE: high for this mode/)).toBeTruthy();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'accept',
      'reject',
      'unknown',
    ]);
    // the only text field is the optional note: there is nothing to type a replacement value into
    expect(
      screen.getAllByRole('textbox').map((t) => t.getAttribute('aria-label')),
    ).toEqual(['Note']);
    expect(document.querySelector('input[type=number]')).toBeNull();
  });

  it('reports the chosen decision with the note', () => {
    const onDecide = vi.fn();
    table(<ValueRow item={item()} onDecide={onDecide} />);
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: 'checked page 4' },
    });
    fireEvent.click(screen.getByText('reject'));
    expect(onDecide).toHaveBeenCalledWith('reject', 'checked page 4');
  });

  it('displays who decided, type and version, and on conflict shows the current decision from the server', () => {
    const current: ValueDecision = {
      candidate_id: 'c1',
      decision: 'accept',
      approver: 'Ada Admin',
      approver_type: 'human',
      checks: ['evidence reviewed'],
      note: null,
      version: 3,
      decided_at: '2027-01-01T10:00:00Z',
    };
    table(
      <ValueRow item={item()} conflict={current} onDecide={() => undefined} />,
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Ada Admin');
    expect(alert.textContent).toContain('human');
    expect(alert.textContent).toContain('accept, v3');
  });

  it('a decided value shows the approver and can be disabled while saving', () => {
    const d: ValueDecision = {
      candidate_id: 'c1',
      decision: 'unknown',
      approver: 'Bo',
      approver_type: 'ai',
      checks: ['x'],
      note: 'unclear',
      version: 1,
      decided_at: '2027-01-01T10:00:00Z',
    };
    table(<ValueRow item={item(d)} busy onDecide={() => undefined} />);
    expect(screen.getByText(/Bo \(ai\)/)).toBeTruthy();
    expect(screen.getByText('unclear')).toBeTruthy();
    expect((screen.getByText('accept') as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
