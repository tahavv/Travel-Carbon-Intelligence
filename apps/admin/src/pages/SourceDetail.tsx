import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, fmtTime } from '../api';
import { AuditTable } from '../components/AuditTable';

interface Detail {
  id: string;
  publisher: string;
  title: string;
  media_type: string;
  checksum_sha256: string;
  source_url: string | null;
  publication_year: number | null;
  license_identifier: string | null;
  license_url: string | null;
  license_review_status: string;
  runs: { id: string; status: string; created_at: string }[];
}

export function SourceDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [s, setS] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<Detail>('GET', `/internal/sources/${id}`)
      .then(setS)
      .catch((e) => setErr(e.message));
  }, [id]);
  if (err) return <div className="banner err">{err}</div>;
  if (!s) return <p>Loading…</p>;
  const start = async () => {
    try {
      const run = await api<{ id: string }>('POST', '/internal/extractions', {
        source_document_id: s.id,
      });
      nav(`/runs/${run.id}`);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const ok = ['approved', 'restricted'].includes(s.license_review_status);
  return (
    <>
      <h1>{s.title}</h1>
      {!ok && (
        <div className="banner warn" role="alert">
          Licence review is <b>{s.license_review_status}</b>. Values can be
          extracted, but a release built on this source cannot be published
          until the licence is approved or restricted.
        </div>
      )}
      <div className="panel">
        <table>
          <tbody>
            <tr>
              <th>Publisher</th>
              <td>{s.publisher}</td>
            </tr>
            <tr>
              <th>Type</th>
              <td>{s.media_type}</td>
            </tr>
            <tr>
              <th>Year</th>
              <td>{s.publication_year ?? '—'}</td>
            </tr>
            <tr>
              <th>URL</th>
              <td>{s.source_url ?? '—'}</td>
            </tr>
            <tr>
              <th>Licence</th>
              <td>
                {s.license_identifier ?? '—'} {s.license_url}
              </td>
            </tr>
            <tr>
              <th>Checksum (SHA-256)</th>
              <td>
                <code>{s.checksum_sha256}</code>
              </td>
            </tr>
          </tbody>
        </table>
        <div className="row" style={{ marginTop: '0.8rem' }}>
          <button
            type="button"
            onClick={start}
            disabled={s.license_review_status === 'rejected'}
          >
            Start run
          </button>
          {s.license_review_status === 'rejected' && (
            <span className="muted">
              Licence rejected: runs cannot be started.
            </span>
          )}
        </div>
      </div>
      <h2>Runs</h2>
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Run</th>
              <th>Status</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {s.runs.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link to={`/runs/${r.id}`}>{r.id.slice(0, 8)}</Link>
                </td>
                <td>
                  <span className={`pill ${r.status}`}>{r.status}</span>
                </td>
                <td>{fmtTime(r.created_at)}</td>
              </tr>
            ))}
            {!s.runs.length && (
              <tr>
                <td colSpan={3} className="muted">
                  No runs yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <h2>Audit</h2>
      <div className="panel">
        <AuditTable query={`object_type=source&object_id=${s.id}`} />
      </div>
    </>
  );
}
