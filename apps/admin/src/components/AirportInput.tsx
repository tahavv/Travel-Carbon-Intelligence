import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';

export interface AirportHit {
  iata: string | null;
  icao: string | null;
  name: string;
  country: string | null;
  region: string | null;
}
const code = (a: AirportHit) => a.iata ?? a.icao ?? '';

// Typeahead over the stored airports. Debounced; arrow keys, Enter and Escape follow the ARIA
// combobox pattern. Choosing a hit stores its code; free text is kept so a known code can be typed.
export function AirportInput({
  label,
  value,
  onChange,
  required,
  debounceMs = 250,
}: {
  label: string;
  value: string;
  onChange: (code: string) => void;
  required?: boolean;
  debounceMs?: number;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  const [hits, setHits] = useState<AirportHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [note, setNote] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Keep what was typed (lower case); sync only when the parent changes the code.
  useEffect(
    () => setText((t) => (t.toUpperCase() === value ? t : value)),
    [value],
  );

  const search = (q: string) => {
    clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setHits([]);
      setOpen(false);
      setNote('');
      return;
    }
    timer.current = setTimeout(() => {
      api<{ airports: AirportHit[] }>(
        'GET',
        `/internal/console/airports/search?q=${encodeURIComponent(q.trim())}&limit=8`,
      )
        .then((r) => {
          setHits(r.airports);
          setActive(-1);
          // A late answer must not reopen the list once the user has left the field.
          setOpen(document.activeElement === box.current);
          setNote(r.airports.length ? '' : 'No airport found');
        })
        .catch((e) => setNote((e as Error).message));
    }, debounceMs);
  };
  const pick = (a: AirportHit) => {
    onChange(code(a));
    setText(code(a));
    setOpen(false);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open && hits.length) {
        setOpen(true);
        return setActive(0);
      }
      const d = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a + d + hits.length) % hits.length);
    } else if (e.key === 'Enter' && open && active >= 0) {
      e.preventDefault();
      pick(hits[active]);
    } else if (e.key === 'Escape') setOpen(false);
  };

  return (
    <label className="ta">
      {label}
      {required && <span aria-hidden="true"> *</span>}
      <input
        ref={box}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        aria-required={required}
        autoComplete="off"
        value={text}
        placeholder="City, name or code"
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.toUpperCase());
          search(e.target.value);
        }}
        onKeyDown={onKey}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
      />
      {note && <span className="muted">{note}</span>}
      {open && hits.length > 0 && (
        <ul id={`${id}-list`} role="listbox" className="ta-list">
          {hits.map((a, i) => (
            <li
              key={`${a.iata}${a.icao}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'on' : ''}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(a);
              }}
            >
              <b>{code(a)}</b> {a.name}
              <span className="muted">
                {' '}
                {[a.region, a.country].filter(Boolean).join(', ')}
                {a.iata && a.icao ? ` · ${a.icao}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </label>
  );
}
