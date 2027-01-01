import { useEffect, useState } from 'react';
import { api, ApiFailure } from '../api';

interface Release {
  id: string;
  methodology: string;
  release: string;
  status: string;
  license_review_status: string;
  approved_by: string | null;
  latest_decision: string | null;
  latest_reviewer: string | null;
  latest_run_id: string | null;
}

export function Releases() {
  const [items, setItems] = useState<Release[]>([]);
  const [msg, setMsg] = useState<{
    kind: 'err' | 'info';
    text: string;
    undecided?: string[];
  } | null>(null);
  const [runId, setRunId] = useState('');
  const [ci, setCi] = useState<Record<string, boolean>>({});
  const load = () =>
    api<{ items: Release[] }>('GET', '/internal/releases').then((r) =>
      setItems(r.items),
    );
  useEffect(() => {
    load();
  }, []);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: 'info', text: ok });
    } catch (e) {
      const a = e as ApiFailure;
      setMsg({
        kind: 'err',
        text: a.message,
        undecided: a.details
          ?.map((d) => String(d.candidate_id))
          .filter((x) => x !== 'undefined'),
      });
    }
    load();
  };
  const decide = (r: Release, decision: string) =>
    run(
      () =>
        api('POST', `/internal/releases/${r.id}/decisions`, {
          decision,
          extraction_run_id: runId || r.latest_run_id,
        }),
      `Decision “${decision}” recorded.`,
    );

  return (
    <>
      <h1>Releases</h1>
      {msg && (
        <div className={`banner ${msg.kind}`} role="status">
          {msg.text}
          {msg.undecided && msg.undecided.length > 0 && (
            <div>Undecided values: {msg.undecided.join(', ')}</div>
          )}
        </div>
      )}
      <label style={{ maxWidth: 420 }}>
        Extraction run id for decisions (the run the release was built from)
        <input
          value={runId}
          onChange={(e) => setRunId(e.target.value.trim())}
          placeholder="uuid of the reviewed run"
        />
      </label>
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Release</th>
              <th>Status</th>
              <th>Licence</th>
              <th>Latest decision</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => {
              const licOk = ['approved', 'restricted'].includes(
                r.license_review_status,
              );
              return (
                <tr key={r.id}>
                  <td>
                    {r.methodology} {r.release}
                  </td>
                  <td>
                    <span
                      className={`pill ${r.status === 'approved' ? 'approved' : r.status === 'review' ? 'review' : 'waiting'}`}
                    >
                      {r.status}
                    </span>
                    {r.approved_by && (
                      <div className="muted">by {r.approved_by}</div>
                    )}
                  </td>
                  <td>
                    {r.license_review_status}
                    {!licOk && (
                      <div className="flag warning">
                        Licence must be approved or restricted to publish
                      </div>
                    )}
                  </td>
                  <td>
                    {r.latest_decision
                      ? `${r.latest_decision} (${r.latest_reviewer})`
                      : '—'}
                  </td>
                  <td>
                    {r.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() =>
                          run(
                            () =>
                              api(
                                'POST',
                                `/internal/releases/${r.id}/submit-review`,
                                {},
                              ),
                            'Submitted for review.',
                          )
                        }
                      >
                        Submit for review
                      </button>
                    )}
                    {r.status === 'review' && (
                      <div>
                        <div className="row">
                          <button
                            type="button"
                            onClick={() => decide(r, 'approve')}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => decide(r, 'request_changes')}
                          >
                            Request changes
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => decide(r, 'reject')}
                          >
                            Reject
                          </button>
                        </div>
                        <label style={{ marginTop: '0.5rem' }}>
                          <input
                            type="checkbox"
                            checked={!!ci[r.id]}
                            onChange={(e) =>
                              setCi({ ...ci, [r.id]: e.target.checked })
                            }
                          />
                          I attest that CI passed for this release (the API
                          trusts this statement)
                        </label>
                        <button
                          type="button"
                          disabled={!ci[r.id]}
                          onClick={() =>
                            run(
                              () =>
                                api(
                                  'POST',
                                  `/internal/releases/${r.id}/publish`,
                                  { ci_status: 'passed' },
                                ),
                              'Release published.',
                            )
                          }
                        >
                          Publish
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {!items.length && (
              <tr>
                <td colSpan={5} className="muted">
                  No releases.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
