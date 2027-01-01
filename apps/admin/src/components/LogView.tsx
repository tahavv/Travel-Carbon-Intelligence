export interface LogLine {
  seq: number;
  stage: string;
  level: string;
  message: string;
  at: string;
}

// Append-only: the page only ever adds lines newer than the last seq it holds.
export function LogView({
  lines,
  stage,
}: {
  lines: LogLine[];
  stage?: string | null;
}) {
  const shown = stage ? lines.filter((l) => l.stage === stage) : lines;
  return (
    <pre className="logs" aria-label="Logs">
      {shown.length === 0 && (
        <span className="lvl-debug">No log lines yet.</span>
      )}
      {shown.map((l) => (
        <div key={l.seq} className={`lvl-${l.level}`}>
          {new Date(l.at).toLocaleTimeString()} [{l.stage}] {l.level}:{' '}
          {l.message}
        </div>
      ))}
    </pre>
  );
}
