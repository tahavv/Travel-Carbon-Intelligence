import { useState } from 'react';
import { api } from '../api';

interface Body {
  body: string;
  total_chars: number;
  next_offset: number | null;
}

// One model request or response, fetched on demand and paged because bodies can be large.
export function LlmBody({
  runId,
  n,
  part,
}: {
  runId: string;
  n: number;
  part: 'request' | 'response';
}) {
  const [text, setText] = useState<string | null>(null);
  const [next, setNext] = useState<number | null>(0);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    try {
      const b = await api<Body>(
        'GET',
        `/internal/runs/${runId}/llm/${n}/${part}?offset=${next ?? 0}`,
      );
      setText((t) => (t ?? '') + b.body);
      setNext(b.next_offset);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div>
      <button
        type="button"
        className="secondary"
        onClick={load}
        disabled={next === null}
      >
        {text === null
          ? `Show ${part}`
          : next === null
            ? `${part} complete`
            : 'Load more'}
      </button>
      {err && <div className="banner err">{err}</div>}
      {text !== null && <pre className="body">{text}</pre>}
    </div>
  );
}
