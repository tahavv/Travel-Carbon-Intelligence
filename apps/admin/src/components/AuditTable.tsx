import { useEffect, useState } from 'react';
import { api, fmtTime } from '../api';
import type { Page } from '../types';

interface Row {
  id: string;
  actor: string;
  action: string;
  object_type: string;
  object_id: string;
  details: Record<string, unknown>;
  at: string;
}

export function AuditTable({ query }: { query: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    api<Page<Row>>('GET', `/internal/audit?limit=50&${query}`)
      .then((p) => setRows(p.items))
      .catch(() => setRows([]));
  }, [query]);
  if (!rows.length) return <p className="muted">No audit entries.</p>;
  return (
    <table aria-label="Audit log">
      <thead>
        <tr>
          <th>When</th>
          <th>Who</th>
          <th>Action</th>
          <th>Object</th>
          <th>Details</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>{fmtTime(r.at)}</td>
            <td>{r.actor}</td>
            <td>{r.action}</td>
            <td>
              {r.object_type} {r.object_id.slice(0, 8)}
            </td>
            <td>
              <code>{JSON.stringify(r.details)}</code>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
