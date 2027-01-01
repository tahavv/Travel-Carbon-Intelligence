import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { AuditTable } from '../components/AuditTable';

interface Info {
  values: {
    default_model: string | null;
    default_prompt_version: string | null;
    ocr_enabled: boolean;
    max_parallel_runs: number;
  };
  allowed: {
    models: string[];
    prompt_versions: string[];
    max_parallel_runs: { min: number; max: number };
  };
}

export function Settings() {
  const [info, setInfo] = useState<Info | null>(null);
  const [v, setV] = useState<Info['values'] | null>(null);
  const [msg, setMsg] = useState<{ kind: 'err' | 'info'; text: string } | null>(
    null,
  );
  const [tick, setTick] = useState(0);
  useEffect(() => {
    api<Info>('GET', '/internal/settings').then((i) => {
      setInfo(i);
      setV(i.values);
    });
  }, []);
  if (!info || !v) return <p>Loading…</p>;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await api<Info>('PATCH', '/internal/settings', v);
      setInfo(r);
      setV(r.values);
      setMsg({
        kind: 'info',
        text: 'Saved. Only runs started from now on use these values.',
      });
      setTick((t) => t + 1);
    } catch (err) {
      setMsg({ kind: 'err', text: (err as Error).message });
    }
  };
  const a = info.allowed;
  return (
    <>
      <h1>Settings</h1>
      <form className="panel" onSubmit={save}>
        {msg && (
          <div className={`banner ${msg.kind}`} role="status">
            {msg.text}
          </div>
        )}
        <div className="grid2">
          <label>
            Default model
            <select
              value={v.default_model ?? ''}
              onChange={(e) => setV({ ...v, default_model: e.target.value })}
            >
              {a.models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label>
            Default prompt version
            <select
              value={v.default_prompt_version ?? ''}
              onChange={(e) =>
                setV({ ...v, default_prompt_version: e.target.value })
              }
            >
              {a.prompt_versions.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label>
            Parallel runs ({a.max_parallel_runs.min}–{a.max_parallel_runs.max})
            <input
              type="number"
              min={a.max_parallel_runs.min}
              max={a.max_parallel_runs.max}
              value={v.max_parallel_runs}
              onChange={(e) =>
                setV({ ...v, max_parallel_runs: Number(e.target.value) })
              }
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={v.ocr_enabled}
              onChange={(e) => setV({ ...v, ocr_enabled: e.target.checked })}
            />
            OCR for scanned pages by default
          </label>
        </div>
        <p className="muted">
          Values are limited to what the server allows. Changing a setting never
          alters an existing run or any published release.
        </p>
        <button type="submit">Save</button>
      </form>
      <h2>History</h2>
      <div className="panel">
        <AuditTable key={tick} query="action=setting.change" />
      </div>
    </>
  );
}
