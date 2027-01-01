import { fmtMs } from '../api';
import type { Stage } from '../types';

const LABEL: Record<string, string> = {
  waiting: 'waiting',
  running: 'running…',
  succeeded: 'done',
  failed: 'failed',
  skipped: 'skipped',
};

// Shows the 7 stages exactly as the API reports them; it derives no state of its own.
export function StageStepper({
  stages,
  selected,
  onSelect,
}: {
  stages: Stage[];
  selected: string | null;
  onSelect: (stage: string) => void;
}) {
  return (
    <ol className="stepper" aria-label="Pipeline stages">
      {stages.map((s) => (
        <li
          key={s.stage}
          className={`${s.status}${s.stage === selected ? ' selected' : ''}`}
          data-status={s.status}
        >
          <button type="button" onClick={() => onSelect(s.stage)}>
            <span className="name">{s.stage}</span>
            <span className="meta">
              {LABEL[s.status]} {fmtMs(s.duration_ms)}
              {s.stage === 'extract' && s.details.chunks
                ? ` · chunk ${s.details.chunks.done}/${s.details.chunks.total}`
                : ''}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}
