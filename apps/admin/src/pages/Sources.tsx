import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, ApiFailure, fmtTime } from '../api';
import type { Page } from '../types';

interface Source {
  id: string;
  publisher: string;
  title: string;
  media_type: string;
  checksum_sha256: string;
  license_review_status: string;
  created_at: string;
  run_count: number;
}

const TYPES: Record<string, string> = {
  pdf: 'pdf',
  xlsx: 'xlsx',
  csv: 'csv',
  html: 'html',
  htm: 'html',
};
// The server accepts only [\w.-]{1,100}.
export const safeName = (n: string) => n.replace(/[^\w.-]/g, '_').slice(0, 100);
export const mediaTypeOf = (name: string) =>
  TYPES[name.split('.').pop()?.toLowerCase() ?? ''];

const toBase64 = (buf: ArrayBuffer) => {
  let s = '';
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i += 0x8000)
    s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

export function Sources() {
  const [items, setItems] = useState<Source[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({
    publisher: '',
    title: '',
    year: '',
    url: '',
    licence: '',
    licenceUrl: '',
    status: 'pending',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{
    kind: 'err' | 'info';
    text: string;
    link?: string;
  } | null>(null);
  const load = () =>
    api<Page<Source>>('GET', '/internal/sources?limit=100').then((p) =>
      setItems(p.items),
    );
  useEffect(() => {
    load();
  }, []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const errs: Record<string, string> = {};
    if (!file) errs.file = 'Choose a file';
    else if (!mediaTypeOf(file.name))
      errs.file = 'Only pdf, xlsx, csv or html files';
    if (!f.publisher.trim()) errs.publisher = 'Publisher is required';
    if (!f.title.trim()) errs.title = 'Title is required';
    if (f.year && !/^\d{4}$/.test(f.year)) errs.year = 'Use a four-digit year';
    setErrors(errs);
    if (Object.keys(errs).length || !file) return;
    try {
      const r = await api<Source & { created: boolean }>(
        'POST',
        '/internal/sources',
        {
          publisher: f.publisher.trim(),
          title: f.title.trim(),
          publication_year: f.year ? Number(f.year) : null,
          source_url: f.url || null,
          media_type: mediaTypeOf(file.name),
          filename: safeName(file.name),
          license_identifier: f.licence || null,
          license_url: f.licenceUrl || null,
          license_review_status: f.status,
          content_base64: toBase64(await file.arrayBuffer()),
        },
      );
      if (r.created)
        setMsg({
          kind: 'info',
          text: `Uploaded “${r.title}”.`,
          link: `/sources/${r.id}`,
        });
      else
        setMsg({
          kind: 'info',
          text: `This file is already registered as “${r.title}”; nothing was added.`,
          link: `/sources/${r.id}`,
        });
      load();
    } catch (err) {
      const a = err as ApiFailure;
      const fields = Object.fromEntries(
        (a.details ?? []).map((d) => [String(d.path), String(d.message)]),
      );
      setErrors({
        ...(fields.title ? { title: fields.title } : {}),
        ...(fields.publisher ? { publisher: fields.publisher } : {}),
        ...(fields.filename ? { file: fields.filename } : {}),
      });
      setMsg({
        kind: 'err',
        text:
          a.message +
          (a.details?.length
            ? `: ${a.details.map((d) => `${d.path} ${d.message}`).join('; ')}`
            : ''),
      });
    }
  };

  return (
    <>
      <h1>Sources</h1>
      <form className="panel" onSubmit={submit} aria-label="Upload a source">
        <h2 style={{ marginTop: 0 }}>Upload a source document</h2>
        {msg && (
          <div className={`banner ${msg.kind}`} role="status">
            {msg.text} {msg.link && <Link to={msg.link}>Open source</Link>}
          </div>
        )}
        <div className="grid2">
          <label>
            File (pdf, xlsx, csv, html)
            <input
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            {errors.file && <span className="flag">{errors.file}</span>}
          </label>
          <label>
            Publisher
            <input value={f.publisher} onChange={set('publisher')} />
            {errors.publisher && (
              <span className="flag">{errors.publisher}</span>
            )}
          </label>
          <label>
            Title
            <input value={f.title} onChange={set('title')} />
            {errors.title && <span className="flag">{errors.title}</span>}
          </label>
          <label>
            Publication year
            <input value={f.year} onChange={set('year')} inputMode="numeric" />
            {errors.year && <span className="flag">{errors.year}</span>}
          </label>
          <label>
            Source URL
            <input value={f.url} onChange={set('url')} />
          </label>
          <label>
            Licence identifier
            <input value={f.licence} onChange={set('licence')} />
          </label>
          <label>
            Licence URL
            <input value={f.licenceUrl} onChange={set('licenceUrl')} />
          </label>
          <label>
            Licence review
            <select value={f.status} onChange={set('status')}>
              {['pending', 'approved', 'restricted', 'rejected'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <button type="submit">Upload</button>
      </form>
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Title</th>
              <th>Publisher</th>
              <th>Type</th>
              <th>Licence</th>
              <th>Checksum</th>
              <th>Runs</th>
              <th>Added</th>
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id}>
                <td>
                  <Link to={`/sources/${s.id}`}>{s.title}</Link>
                </td>
                <td>{s.publisher}</td>
                <td>{s.media_type}</td>
                <td>
                  <span
                    className={`pill ${s.license_review_status === 'rejected' ? 'failed' : s.license_review_status === 'pending' ? 'running' : 'succeeded'}`}
                  >
                    {s.license_review_status}
                  </span>
                </td>
                <td>
                  <code>{s.checksum_sha256.slice(0, 12)}</code>
                </td>
                <td>{s.run_count}</td>
                <td>{fmtTime(s.created_at)}</td>
              </tr>
            ))}
            {!items.length && (
              <tr>
                <td colSpan={7} className="muted">
                  No sources yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
