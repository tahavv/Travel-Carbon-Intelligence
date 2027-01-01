import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, fmtTime } from '../api';
import { LogView, type LogLine } from '../components/LogView';
import { StagePanel } from '../components/StagePanel';
import { StageStepper } from '../components/StageStepper';
import { AuditTable } from '../components/AuditTable';
import type { RunDetail } from '../types';

interface SettingsInfo {
  values: Record<string, unknown>;
  allowed: { models: string[]; prompt_versions: string[] };
}
const LIVE = ['queued', 'running'];

export function RunPipeline() {
  const { id } = useParams();
  const nav = useNavigate();
  const [run, setRun] = useState<RunDetail | null>(null);
  const [lines, setLines] = useState<LogLine[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rerun, setRerun] = useState<{
    model: string;
    prompt_version: string;
    ocr_enabled: boolean;
  } | null>(null);
  const [allowed, setAllowed] = useState<SettingsInfo['allowed'] | null>(null);
  const last = useRef(0);

  const poll = useCallback(async () => {
    try {
      const d = await api<RunDetail>('GET', `/internal/runs/${id}`);
      const l = await api<{ items: LogLine[]; last_seq: number }>(
        'GET',
        `/internal/runs/${id}/logs?after=${last.current}&limit=500`,
      );
      if (l.items.length) {
        last.current = l.last_seq;
        setLines((x) => [...x, ...l.items]);
      }
      setRun(d);
      setSel(
        (s) =>
          s ??
          d.stages.find((x) => x.status === 'failed')?.stage ??
          d.stages.find((x) => x.status === 'running')?.stage ??
          'parse',
      );
      return d;
    } catch (e) {
      setErr((e as Error).message);
      return null;
    }
  }, [id]);

  useEffect(() => {
    last.current = 0;
    setLines([]);
    setRun(null);
    setSel(null);
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const d = await poll();
      if (!stop && d && LIVE.includes(d.status)) t = setTimeout(tick, 2000);
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [poll]);

  const act = async (path: string, body?: unknown) => {
    setErr(null);
    try {
      const r = await api<{ id: string }>(
        'POST',
        `/internal/runs/${id}/${path}`,
        body,
      );
      if (path === 'cancel') await poll();
      else nav(`/runs/${r.id}`);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const openRerun = async () => {
    const s = await api<SettingsInfo>('GET', '/internal/settings');
    setAllowed(s.allowed);
    setRerun({
      model: run?.settings.model ?? s.allowed.models[0] ?? '',
      prompt_version:
        run?.settings.prompt_version ?? s.allowed.prompt_versions[0] ?? '',
      ocr_enabled: !!run?.settings.ocr_enabled,
    });
  };

  if (!run)
    return err ? <div className="banner err">{err}</div> : <p>Loading…</p>;
  const failed = run.stages.find((s) => s.status === 'failed');
  const stage = run.stages.find((s) => s.stage === sel) ?? run.stages[0]!;
  return (
    <>
      <h1>
        Run {run.id.slice(0, 8)}{' '}
        <span className={`pill ${run.status}`}>{run.status}</span>
      </h1>
      <p className="muted">
        <Link to={`/sources/${run.source.id}`}>{run.source.title}</Link> ·{' '}
        {run.settings.model ?? 'default model'} / prompt{' '}
        {run.settings.prompt_version ?? 'default'} · OCR{' '}
        {run.settings.ocr_enabled ? 'on' : 'off'} · by {run.created_by} ·
        created {fmtTime(run.created_at)}
        {run.parent_run_id && (
          <>
            {' '}
            · rerun of{' '}
            <Link to={`/runs/${run.parent_run_id}`}>
              {run.parent_run_id.slice(0, 8)}
            </Link>{' '}
            (
            <Link to={`/compare?a=${run.parent_run_id}&b=${run.id}`}>
              compare
            </Link>
            )
          </>
        )}
      </p>
      {run.status === 'queued' && (
        <div className="banner info">
          Queued for {run.queued_for_s ?? 0} s. A worker will pick it up.
        </div>
      )}
      {run.cancel_requested && run.status === 'running' && (
        <div className="banner warn">
          Cancel requested; the run stops before its next stage.
        </div>
      )}
      {failed && (
        <div className="banner err" role="alert">
          Stage <b>{failed.stage}</b> failed:{' '}
          {run.error_summary ?? String(failed.details.error ?? '')}
        </div>
      )}
      {err && <div className="banner err">{err}</div>}
      <div className="row" style={{ marginBottom: '0.8rem' }}>
        {LIVE.includes(run.status) && (
          <button
            type="button"
            className="danger"
            onClick={() => act('cancel')}
          >
            Cancel
          </button>
        )}
        {['failed', 'cancelled'].includes(run.status) && (
          <button type="button" onClick={() => act('retry')}>
            Retry
          </button>
        )}
        {!LIVE.includes(run.status) && (
          <button type="button" className="secondary" onClick={openRerun}>
            Rerun with other settings…
          </button>
        )}
        {['review', 'approved', 'rejected'].includes(run.status) && (
          <Link to={`/runs/${run.id}/review`}>
            <button type="button">Review values</button>
          </Link>
        )}
      </div>
      {rerun && allowed && (
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            act('rerun', { settings: rerun });
          }}
        >
          <div className="grid2">
            <label>
              Model
              <select
                value={rerun.model}
                onChange={(e) => setRerun({ ...rerun, model: e.target.value })}
              >
                {allowed.models.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label>
              Prompt version
              <select
                value={rerun.prompt_version}
                onChange={(e) =>
                  setRerun({ ...rerun, prompt_version: e.target.value })
                }
              >
                {allowed.prompt_versions.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            <input
              type="checkbox"
              checked={rerun.ocr_enabled}
              onChange={(e) =>
                setRerun({ ...rerun, ocr_enabled: e.target.checked })
              }
            />
            OCR for scanned pages
          </label>
          <div className="row">
            <button type="submit">Start rerun</button>
            <button
              type="button"
              className="secondary"
              onClick={() => setRerun(null)}
            >
              Close
            </button>
          </div>
        </form>
      )}
      <StageStepper
        stages={run.stages}
        selected={stage.stage}
        onSelect={setSel}
      />
      <StagePanel runId={run.id} stage={stage} />
      <h2>
        Logs{' '}
        {sel && (
          <span className="muted">
            ({sel};{' '}
            <a
              href="#all"
              onClick={(e) => {
                e.preventDefault();
                setSel(null);
              }}
            >
              all
            </a>
            )
          </span>
        )}
      </h2>
      <LogView
        lines={lines}
        stage={sel && lines.some((l) => l.stage === sel) ? sel : null}
      />
      <h2>Audit</h2>
      <div className="panel">
        <AuditTable query={`object_type=run&object_id=${run.id}`} />
      </div>
    </>
  );
}
