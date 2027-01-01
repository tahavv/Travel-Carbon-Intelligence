import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiFailure } from '../api';
import { AirportInput } from '../components/AirportInput';
import {
  buildRequest,
  fieldsFor,
  missingRequired,
  toCurl,
  type InputField,
  type ItemForm,
  type MethodologyInfo,
} from '../calc';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Result = Record<string, any>;

let seq = 0;
const newItem = (): ItemForm => ({
  key: ++seq,
  id: '',
  values: {},
  legs: [{}],
});

function FieldInput({
  f,
  value,
  onChange,
}: {
  f: InputField;
  value: string;
  onChange: (v: string) => void;
}) {
  if (f.type === 'airport')
    return (
      <AirportInput
        label={f.label}
        value={value}
        onChange={onChange}
        required={f.required}
      />
    );
  const label = (
    <>
      {f.label}
      {f.required && <span aria-hidden="true"> *</span>}
    </>
  );
  if (f.type === 'enum')
    return (
      <label>
        {label}
        <select
          value={value}
          required={f.required}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{f.required ? 'Choose…' : 'Not set'}</option>
          {f.options?.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
    );
  return (
    <label>
      {label}
      <input
        type={
          f.type === 'date' ? 'date' : f.type === 'integer' ? 'number' : 'text'
        }
        min={f.min}
        max={f.max}
        required={f.required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

const Pill = ({ s }: { s: string }) => (
  <span
    className={`pill ${s === 'success' ? 'succeeded' : s === 'partial' ? 'running' : 'failed'}`}
  >
    {s}
  </span>
);

function ItemCard({ r }: { r: Result }) {
  const e = r.emissions;
  return (
    <article className="panel" aria-label={`Result ${r.id}`}>
      <div className="row">
        <b>{r.id}</b> <Pill s={r.status} />
        {r.methodology && (
          <span className="muted">
            {r.methodology.id}
            {r.methodology.version ? ` ${r.methodology.version}` : ''}
            {r.methodology.implementation_version
              ? ` · impl ${r.methodology.implementation_version}`
              : ''}
            {r.methodology.provider
              ? ` · ${r.methodology.provider} ${r.methodology.provider_version ?? ''}`
              : ''}
          </span>
        )}
      </div>
      {e && (
        <p className="big">
          {e.value} {e.unit}{' '}
          <span className="muted">
            {e.gas_basis} · {e.lifecycle_scope} · non-CO2 included:{' '}
            {String(e.non_co2_included)}
          </span>
        </p>
      )}
      {r.distance && (
        <p className="muted">
          Distance {r.distance.value} {r.distance.unit}
        </p>
      )}
      {r.error && (
        <div className="banner err" role="alert">
          <code>{r.error.code}</code> {r.error.message}
        </div>
      )}
      {r.warnings?.map((w: string) => (
        <div key={w} className="banner warn">
          {w}
        </div>
      ))}
      {r.assumptions?.length > 0 && (
        <ul className="muted">
          {r.assumptions.map((a: string) => (
            <li key={a}>Assumption: {a}</li>
          ))}
        </ul>
      )}
      {r.reference_data?.length > 0 && (
        <p className="muted">Reference data: {r.reference_data.join(', ')}</p>
      )}
      {r.audit && (
        <details>
          <summary>Factor, evidence and audit trace</summary>
          {(
            [
              'factor_references',
              'source_references',
              'calculation_steps',
            ] as const
          ).map((k) => (
            <div key={k}>
              <h3>{k.replace('_', ' ')}</h3>
              <pre className="body">{JSON.stringify(r.audit[k], null, 2)}</pre>
            </div>
          ))}
        </details>
      )}
    </article>
  );
}

export function Calculate() {
  const [ms, setMs] = useState<MethodologyInfo[] | null>(null);
  const [mid, setMid] = useState('');
  const [version, setVersion] = useState('');
  const [items, setItems] = useState<ItemForm[]>([newItem()]);
  const [unit, setUnit] = useState('kg');
  const [audit, setAudit] = useState(true);
  const [hints, setHints] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState<ApiFailure | Error | null>(null);
  const [sent, setSent] = useState<unknown>(null);

  useEffect(() => {
    api<{ methodologies: MethodologyInfo[] }>(
      'GET',
      '/internal/console/methodologies',
    )
      .then((r) => {
        setMs(r.methodologies);
        setMid(r.methodologies[0]?.id ?? '');
      })
      .catch(setErr);
  }, []);
  const m = ms?.find((x) => x.id === mid);
  const fields = useMemo(() => (m ? fieldsFor(m, version) : []), [m, version]);
  const itemFields = fields.filter((f) => f.scope === 'item');
  const legFields = fields.filter((f) => f.scope === 'leg');
  const preview = m
    ? buildRequest(m, version, items, fields, {
        carbon_unit: unit,
        include_audit: audit,
      })
    : null;

  const patch = (key: number, fn: (i: ItemForm) => ItemForm) =>
    setItems((p) => p.map((i) => (i.key === key ? fn(i) : i)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!m || !preview) return;
    const missing = missingRequired(items, fields);
    setHints(missing);
    if (missing.length) return;
    setBusy(true);
    setErr(null);
    setRes(null);
    setSent(preview);
    try {
      setRes(
        await api<Result>('POST', '/internal/console/calculations', preview),
      );
    } catch (x) {
      setErr(x as Error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1>Calculation test</h1>
      <p className="muted">
        Sends the request to the same calculation service as{' '}
        <code>POST /v1/calculations</code>. Inputs come from the selected
        methodology; <span aria-hidden="true">*</span> marks required ones.
      </p>
      {err && !ms && (
        <div className="banner err" role="alert">
          {err.message}
        </div>
      )}
      {ms && (
        <form
          className="panel"
          onSubmit={submit}
          aria-label="Calculation test"
          noValidate
        >
          <div className="grid2">
            <label>
              Methodology
              <select
                value={mid}
                onChange={(e) => {
                  setMid(e.target.value);
                  setVersion('');
                  setRes(null);
                  setErr(null);
                }}
              >
                {ms.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} ({x.id}
                    {x.kind === 'external_provider' ? ', provider' : ''})
                  </option>
                ))}
              </select>
            </label>
            {m && m.releases.length > 0 ? (
              <label>
                Release
                <select
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                >
                  <option value="">Latest approved for the travel date</option>
                  {m.releases.map((r) => (
                    <option key={r.version} value={r.version}>
                      {r.version} ({r.status})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="muted">
                External provider: no registry release; the provider answers
                live.
              </p>
            )}
          </div>
          {items.map((it, n) => (
            <fieldset key={it.key} className="panel item">
              <legend>Item {n + 1}</legend>
              <div className="grid2">
                <label>
                  Item id
                  <input
                    value={it.id}
                    placeholder={`item-${it.key}`}
                    onChange={(e) =>
                      patch(it.key, (i) => ({ ...i, id: e.target.value }))
                    }
                  />
                </label>
                {itemFields.map((f) => (
                  <FieldInput
                    key={f.name}
                    f={f}
                    value={it.values[f.name] ?? ''}
                    onChange={(v) =>
                      patch(it.key, (i) => ({
                        ...i,
                        values: { ...i.values, [f.name]: v },
                      }))
                    }
                  />
                ))}
              </div>
              {it.legs.map((leg, j) => (
                <div key={j} className="leg">
                  <div className="row">
                    <b>Leg {j + 1}</b>
                    {it.legs.length > 1 && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() =>
                          patch(it.key, (i) => ({
                            ...i,
                            legs: i.legs.filter((_, k) => k !== j),
                          }))
                        }
                      >
                        Remove leg {j + 1}
                      </button>
                    )}
                  </div>
                  <div className="grid2">
                    {legFields.map((f) => (
                      <FieldInput
                        key={f.name}
                        f={f}
                        value={leg[f.name] ?? ''}
                        onChange={(v) =>
                          patch(it.key, (i) => ({
                            ...i,
                            legs: i.legs.map((l, k) =>
                              k === j ? { ...l, [f.name]: v } : l,
                            ),
                          }))
                        }
                      />
                    ))}
                  </div>
                </div>
              ))}
              <div className="row">
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    patch(it.key, (i) => ({ ...i, legs: [...i.legs, {}] }))
                  }
                >
                  Add leg
                </button>
                {items.length > 1 && (
                  <button
                    type="button"
                    className="danger"
                    onClick={() =>
                      setItems((p) => p.filter((x) => x.key !== it.key))
                    }
                  >
                    Remove item {n + 1}
                  </button>
                )}
              </div>
            </fieldset>
          ))}
          <div className="row">
            <button
              type="button"
              className="secondary"
              onClick={() => setItems((p) => [...p, newItem()])}
            >
              Add item
            </button>
            <label>
              Unit
              <select value={unit} onChange={(e) => setUnit(e.target.value)}>
                {['g', 'kg', 't'].map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={audit}
                onChange={(e) => setAudit(e.target.checked)}
              />
              Include audit trace
            </label>
            <span className="grow" />
            <button type="submit" disabled={busy}>
              {busy ? 'Calculating…' : 'Calculate'}
            </button>
          </div>
          {hints.length > 0 && (
            <div className="banner warn" role="alert">
              <ul>
                {hints.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </div>
          )}
        </form>
      )}

      {err && ms && (
        <div className="banner err" role="alert">
          <b>{err instanceof ApiFailure ? err.code : 'ERROR'}</b> {err.message}
          {err instanceof ApiFailure && err.details && (
            <pre className="body">{JSON.stringify(err.details, null, 2)}</pre>
          )}
        </div>
      )}

      {res && (
        <section aria-label="Result">
          <h2>Result</h2>
          <div className="panel">
            <div className="row">
              <Pill s={res.status} />{' '}
              <span className="muted">calculation {res.calculation_id}</span>
            </div>
            <p className="big">
              {res.total.value !== undefined
                ? `${res.total.value} ${res.total.unit}`
                : 'No total'}
              <span className="muted">
                {' '}
                {res.total.aggregation_status}
                {res.total.gas_basis
                  ? ` · ${res.total.gas_basis} · ${res.total.lifecycle_scope}`
                  : ''}
              </span>
            </p>
            {res.total.excluded_items?.map((x: Result) => (
              <div key={x.id} className="banner warn">
                Not in total: {x.id} — {x.reason}
              </div>
            ))}
          </div>
          {res.items.map((r: Result) => (
            <ItemCard key={r.id} r={r} />
          ))}
        </section>
      )}

      {sent != null && (
        <details className="panel" open>
          <summary>Request JSON and curl</summary>
          <pre className="body">{JSON.stringify(sent, null, 2)}</pre>
          <pre className="body">{toCurl(window.location.origin, sent)}</pre>
        </details>
      )}
    </>
  );
}
