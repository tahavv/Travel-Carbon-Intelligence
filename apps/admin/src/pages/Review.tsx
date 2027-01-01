import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiFailure } from '../api';
import { ValueRow, type Choice } from '../components/ValueRow';
import type { RunDetail, ValueDecision, ValueItem } from '../types';

export function Review() {
  const { id } = useParams();
  const [items, setItems] = useState<ValueItem[]>([]);
  const [run, setRun] = useState<RunDetail | null>(null);
  const [filter, setFilter] = useState('all');
  const [err, setErr] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<
    Record<string, ValueDecision | null>
  >({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [v, r] = await Promise.all([
        api<{ items: ValueItem[] }>('GET', `/internal/runs/${id}/values`),
        api<RunDetail>('GET', `/internal/runs/${id}`),
      ]);
      setItems(v.items);
      setRun(r);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const decide = async (it: ValueItem, choice: Choice, note: string) => {
    setBusy(it.candidate_id);
    setErr(null);
    try {
      await api(
        'PUT',
        `/internal/runs/${id}/values/${it.candidate_id}/decision`,
        {
          decision: choice,
          note: note || undefined,
          expected_version: it.decision?.version ?? 0,
        },
      );
      setConflicts((c) => ({ ...c, [it.candidate_id]: null }));
    } catch (e) {
      if (
        e instanceof ApiFailure &&
        e.status === 409 &&
        e.details?.[0]?.current
      )
        setConflicts((c) => ({
          ...c,
          [it.candidate_id]: e.details![0]!.current as ValueDecision,
        }));
      else setErr((e as Error).message);
    } finally {
      setBusy(null);
      await load(); // the API, not this page, says what is decided
    }
  };

  const decided = items.filter((i) => i.decision).length;
  const flagged = (i: ValueItem) => i.flags.length > 0;
  const shown = items.filter((i) =>
    filter === 'all'
      ? true
      : filter === 'flagged'
        ? flagged(i)
        : filter === 'undecided'
          ? !i.decision
          : !flagged(i),
  );
  const open = run?.status === 'review';
  return (
    <>
      <h1>
        Review values{' '}
        {run && <span className={`pill ${run.status}`}>{run.status}</span>}
      </h1>
      <p>
        <Link to={`/runs/${id}`}>← pipeline</Link>
      </p>
      {err && (
        <div className="banner err" role="alert">
          {err}
        </div>
      )}
      {run && !open && (
        <div className="banner info">
          This run is {run.status}: decisions are closed.
        </div>
      )}
      <div className="row">
        <b>
          {decided} of {items.length} decided
        </b>{' '}
        · <span>{items.length - decided} undecided</span>
        <span style={{ flex: 1 }} />
        <label style={{ margin: 0 }}>
          Show
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">all</option>
            <option value="undecided">undecided</option>
            <option value="flagged">with flags</option>
            <option value="clean">without flags</option>
          </select>
        </label>
      </div>
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Proposed value</th>
              <th>Evidence and flags</th>
              <th>Decision</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((it) => (
              <ValueRow
                key={it.candidate_id + (it.decision?.version ?? 0)}
                item={it}
                busy={!open || busy === it.candidate_id}
                conflict={conflicts[it.candidate_id]}
                onDecide={(c, n) => decide(it, c, n)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
