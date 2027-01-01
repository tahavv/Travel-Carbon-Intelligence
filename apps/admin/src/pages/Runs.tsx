import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, fmtTime } from '../api';
import type { Page, RunSettings } from '../types';

interface Run {
  id: string;
  status: string;
  source_title: string;
  settings: RunSettings;
  created_by: string | null;
  created_at: string;
  queued_for_s: number | null;
}
type List = Page<Run> & {
  worker: { available: boolean; last_seen_at: string | null };
};
const STATUSES = [
  '',
  'queued',
  'running',
  'review',
  'approved',
  'rejected',
  'failed',
  'cancelled',
];

export function Runs() {
  const [status, setStatus] = useState('');
  const [data, setData] = useState<List | null>(null);
  useEffect(() => {
    const load = () =>
      api<List>(
        'GET',
        `/internal/runs?limit=100${status ? `&status=${status}` : ''}`,
      )
        .then(setData)
        .catch(() => undefined);
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [status]);
  return (
    <>
      <h1>Runs</h1>
      {data && !data.worker.available && (
        <div className="banner warn" role="alert">
          No worker is polling
          {data.worker.last_seen_at
            ? ` (last seen ${fmtTime(data.worker.last_seen_at)})`
            : ''}
          . Queued runs will wait until one starts.
        </div>
      )}
      <label style={{ maxWidth: 220 }}>
        Status
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s || 'all'}
            </option>
          ))}
        </select>
      </label>
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Run</th>
              <th>Source</th>
              <th>Status</th>
              <th>Model / prompt</th>
              <th>By</th>
              <th>Created</th>
              <th>Waiting</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link to={`/runs/${r.id}`}>{r.id.slice(0, 8)}</Link>
                </td>
                <td>{r.source_title}</td>
                <td>
                  <span className={`pill ${r.status}`}>{r.status}</span>
                </td>
                <td>
                  {r.settings.model ?? '—'} / {r.settings.prompt_version ?? '—'}
                </td>
                <td>{r.created_by}</td>
                <td>{fmtTime(r.created_at)}</td>
                <td>{r.queued_for_s !== null ? `${r.queued_for_s} s` : ''}</td>
              </tr>
            ))}
            {data && !data.items.length && (
              <tr>
                <td colSpan={7} className="muted">
                  No runs.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
