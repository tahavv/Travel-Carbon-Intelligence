import { fmtTime } from '../api';
import type { Stage } from '../types';
import { LlmBody } from './LlmBody';

const pretty = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

// Details of the selected stage: parse counts, model calls with their bodies, validation flags, draft keys.
export function StagePanel({ runId, stage }: { runId: string; stage: Stage }) {
  const d = stage.details;
  return (
    <section className="panel" aria-label={`${stage.stage} details`}>
      <div className="row">
        <h2 style={{ margin: 0, textTransform: 'capitalize' }}>
          {stage.stage}
        </h2>
        <span className={`pill ${stage.status}`}>{stage.status}</span>
        <span className="muted">
          {fmtTime(stage.started_at)} → {fmtTime(stage.ended_at)}
        </span>
      </div>
      {d.error && <div className="banner err">{String(d.error)}</div>}
      {stage.stage === 'parse' && stage.status !== 'waiting' && (
        <p>
          {d.blocks ?? 0} blocks, {d.ocr_pages ?? 0} OCR page(s)
          {d.unread_pages?.length
            ? `, unread pages: ${d.unread_pages.join(', ')}`
            : ''}
        </p>
      )}
      {stage.stage === 'parse' && d.prefilter && (
        <div data-testid="prefilter">
          <p>
            Pre-filter ({d.prefilter.topic}): kept <b>{d.prefilter.kept}</b> of{' '}
            {d.prefilter.total} blocks, dropped {d.prefilter.dropped}.{' '}
            <b>{d.chunks}</b> chunk(s) of ≤{d.chunk_token_budget} tokens,
            estimated <b>{d.estimated_tokens?.toLocaleString()}</b> input
            tokens over {d.estimated_calls} call(s).
          </p>
          <table>
            <thead>
              <tr>
                <th>Sheet / page</th>
                <th>Kept</th>
                <th>Dropped</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(
                d.prefilter.by_sheet as Record<
                  string,
                  { kept: number; dropped: number }
                >,
              )
                .slice(0, 20)
                .map(([name, v]) => (
                  <tr key={name}>
                    <td>{name}</td>
                    <td>{v.kept}</td>
                    <td>{v.dropped}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="muted">
            Rules:{' '}
            {Object.entries(d.prefilter.by_rule as Record<string, number>)
              .slice(0, 8)
              .map(([k, v]) => `${k}=${v}`)
              .join(', ')}
          </p>
        </div>
      )}
      {stage.stage === 'extract' && (
        <>
          {d.chunks && (
            <p data-testid="chunk-progress">
              Chunk <b>{d.chunks.done}</b>/{d.chunks.total}
              {d.chunks.reused ? ` (${d.chunks.reused} reused)` : ''}.{' '}
              Tokens: estimated {d.estimated_tokens?.toLocaleString()}
              {d.actual_tokens
                ? `, actual ${d.actual_tokens.input_tokens?.toLocaleString()} in / ${d.actual_tokens.output_tokens?.toLocaleString()} out`
                : ', actual not reported by the provider'}
            </p>
          )}
          {d.model_name && (
            <p>
              Model{' '}
              <b>
                {d.model_provider}/{d.model_name}
              </b>
              , prompt <b>{d.prompt_version}</b>
            </p>
          )}
          {(d.calls ?? []).map((c: { n: number; ms: number }) => (
            <div key={c.n} className="panel">
              <b>Call {c.n}</b> <span className="muted">{c.ms} ms</span>
              <div className="grid2">
                <LlmBody runId={runId} n={c.n} part="request" />
                <LlmBody runId={runId} n={c.n} part="response" />
              </div>
            </div>
          ))}
        </>
      )}
      {stage.stage === 'validate' &&
        Array.isArray(d.flags) &&
        (d.flags.length === 0 ? (
          stage.status === 'succeeded' && <p>No validation flags.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Candidate</th>
                <th>Flag</th>
                <th>Severity</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {d.flags.map(
                (
                  f: {
                    candidate_id: string | null;
                    code: string;
                    severity: string;
                    message?: string;
                  },
                  i: number,
                ) => (
                  <tr key={i}>
                    <td>{f.candidate_id ?? '—'}</td>
                    <td>{f.code}</td>
                    <td>
                      <span className={`flag ${f.severity}`}>{f.severity}</span>
                    </td>
                    <td>{f.message}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        ))}
      {stage.stage === 'draft' && d.output_key && (
        <p>
          {d.candidates} candidate(s) stored at <code>{d.output_key}</code>
        </p>
      )}
      {stage.stage === 'review' && d.total !== undefined && (
        <p>
          {d.decided} of {d.total} values decided ({d.accepted} accepted,{' '}
          {d.rejected} rejected, {d.unknown} unknown)
        </p>
      )}
      {stage.stage === 'publish' && d.release_id && (
        <p>Published release {pretty(d.release)}</p>
      )}
      {stage.status === 'waiting' && <p className="muted">Not started.</p>}
      {stage.status === 'skipped' && (
        <p className="muted">Skipped: an earlier stage did not complete.</p>
      )}
    </section>
  );
}
