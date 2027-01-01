const MASK = '[redacted]';
const HEADER = 'authorization|x-api-key|x-internal-token|x-goog-api-key';
const SECRET_ENV = [
  'INTERNAL_API_TOKEN',
  'LLM_API_KEY',
  'LLM_CROSSCHECK_API_KEY',
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Masks credentials in text shown to admins (logs, LLM request/response bodies). Defence in depth:
// the worker never writes headers or keys, this catches anything that slipped into a message.
export function redact(text: string): string {
  let out = text;
  for (const name of SECRET_ENV) {
    const v = process.env[name];
    if (v && v.length >= 6) out = out.replace(new RegExp(escape(v), 'g'), MASK);
  }
  return out
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${MASK}`)
    .replace(
      new RegExp(
        `(["']?(?:${HEADER})["']?\\s*[:=]\\s*["']?)([^"'\\n,}]+)`,
        'gi',
      ),
      `$1${MASK}`,
    )
    .replace(/\bsk-(?:ant-)?[A-Za-z0-9_-]{8,}/g, MASK);
}

export function redactJson<T>(value: T): T {
  if (typeof value === 'string') return redact(value) as T;
  if (Array.isArray(value)) return value.map(redactJson) as T;
  if (value instanceof Date) return value; // keep timestamps intact (JSON-serialised later)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        new RegExp(`^(?:${HEADER})$`, 'i').test(k) ? MASK : redactJson(v),
      ]),
    ) as T;
  return value;
}
