// Prometheus text-format counters for the API process.
// shortcut: per-process memory; use a metrics library/agent when several instances run.
const counters = new Map<string, number>();

const key = (name: string, labels: Record<string, string> = {}) =>
  name +
  (Object.keys(labels).length
    ? `{${Object.entries(labels)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}="${v.replace(/["\\\n]/g, '_')}"`)
        .join(',')}}`
    : '');

export const metrics = {
  inc(name: string, labels?: Record<string, string>, by = 1): void {
    const k = key(name, labels);
    counters.set(k, (counters.get(k) ?? 0) + by);
  },
  render(extra: Record<string, number> = {}): string {
    const all = new Map([...counters, ...Object.entries(extra)]);
    return (
      [...all]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k} ${v}`)
        .join('\n') + '\n'
    );
  },
  reset(): void {
    counters.clear();
  },
};
