import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api';

interface Row {
  candidate_id_a: string | null;
  candidate_id_b: string | null;
  kind: string;
  meaning: string | null;
  value_a: unknown;
  value_b: unknown;
  unit_a: string | null;
  unit_b: string | null;
  same: boolean;
}

export function Compare() {
  const [q] = useSearchParams();
  const a = q.get('a'),
    b = q.get('b');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<{ rows: Row[] }>('GET', `/internal/runs/compare?a=${a}&b=${b}`)
      .then((r) => setRows(r.rows))
      .catch((e) => setErr(e.message));
  }, [a, b]);
  return (
    <>
      <h1>Compare runs</h1>
      <p>
        <Link to={`/runs/${a}`}>{a?.slice(0, 8)}</Link> vs{' '}
        <Link to={`/runs/${b}`}>{b?.slice(0, 8)}</Link>
      </p>
      {err && <div className="banner err">{err}</div>}
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Kind</th>
              <th>Meaning</th>
              <th>Run A</th>
              <th>Run B</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows?.map((r, i) => (
              <tr
                key={i}
                style={r.same ? undefined : { background: '#fdf1d6' }}
              >
                <td>{r.kind}</td>
                <td>{r.meaning}</td>
                <td>
                  {r.candidate_id_a ? (
                    `${String(r.value_a)} ${r.unit_a ?? ''}`
                  ) : (
                    <span className="muted">not in A</span>
                  )}
                </td>
                <td>
                  {r.candidate_id_b ? (
                    `${String(r.value_b)} ${r.unit_b ?? ''}`
                  ) : (
                    <span className="muted">not in B</span>
                  )}
                </td>
                <td>{r.same ? 'same' : 'differs'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
