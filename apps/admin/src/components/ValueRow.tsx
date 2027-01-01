import { useState } from 'react';
import { fmtTime } from '../api';
import type { ValueDecision, ValueItem } from '../types';

export type Choice = 'accept' | 'reject' | 'unknown';

// One proposed value. There is no input for a value: it can only be accepted, rejected or marked unknown.
export function ValueRow({
  item,
  busy,
  onDecide,
  conflict,
}: {
  item: ValueItem;
  busy?: boolean;
  onDecide: (choice: Choice, note: string) => void;
  conflict?: ValueDecision | null;
}) {
  const [note, setNote] = useState('');
  const d = item.decision;
  const ev = item.evidence[0];
  return (
    <tr data-testid={`value-${item.candidate_id}`}>
      <td>
        <b>{String(item.value ?? '—')}</b> {item.unit}
        <div className="muted">
          {item.kind} · {item.meaning ?? 'no meaning stated'}
        </div>
        {item.conditions && (
          <div className="muted">{JSON.stringify(item.conditions)}</div>
        )}
      </td>
      <td>
        {ev ? (
          <span className="muted">
            {ev.sheet ?? (ev.page ? `p.${ev.page}` : '')}
            {ev.row ? ` row ${ev.row}` : ''}
            {ev.excerpt && <div>“{String(ev.excerpt).slice(0, 140)}”</div>}
          </span>
        ) : (
          '—'
        )}
        {item.flags.map((f, i) => (
          <div key={i} className={`flag ${f.severity}`}>
            {f.code}: {f.message}
          </div>
        ))}
      </td>
      <td>
        {conflict && (
          <div className="banner warn" role="alert">
            Already decided by {conflict.approver} ({conflict.approver_type}):{' '}
            {conflict.decision}, v{conflict.version}
          </div>
        )}
        {d && (
          <div>
            <span className={`pill ${d.decision}`}>{d.decision}</span>{' '}
            <span className="muted">
              {d.approver} ({d.approver_type}) {fmtTime(d.decided_at)}
            </span>
            <div className="muted">checks: {d.checks.join(', ') || '—'}</div>
            {d.note && <div className="muted">{d.note}</div>}
          </div>
        )}
        <div className="row">
          <input
            aria-label="Note"
            placeholder="note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            style={{ flex: 1, minWidth: 110 }}
          />
          {(['accept', 'reject', 'unknown'] as Choice[]).map((c) => (
            <button
              key={c}
              type="button"
              className={c === 'accept' ? '' : 'secondary'}
              disabled={busy}
              onClick={() => onDecide(c, note)}
            >
              {c}
            </button>
          ))}
        </div>
      </td>
    </tr>
  );
}
