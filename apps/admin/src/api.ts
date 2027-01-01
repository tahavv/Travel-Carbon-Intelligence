export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>[],
  ) {
    super(message);
  }
}

// One place for fetch: same-origin cookie, JSON in and out, errors from the { code, message, details }
// envelope. A 401 on anything but the login call sends the admin to the login page.
export async function api<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers:
      body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/admin/auth/login'))
      window.location.assign('/admin/login');
    throw new ApiFailure(
      res.status,
      data?.code ?? 'ERROR',
      data?.message ?? `HTTP ${res.status}`,
      data?.details,
    );
  }
  return data as T;
}

export const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString() : '—';
export const fmtMs = (ms: number | null) =>
  ms === null ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
