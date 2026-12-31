export class TransientError extends Error {}

export interface RetryPolicy {
  timeoutMs: number;
  retries: number; // extra attempts after the first
  baseDelayMs: number;
}

export const DEFAULT_RETRY: RetryPolicy = {
  timeoutMs: 5_000,
  retries: 2,
  baseDelayMs: 200,
};

// Bounded retry with a per-attempt timeout. Only TransientError (timeout, network, 5xx, 429) retries.
export async function withRetry<T>(
  attempt: (signal: AbortSignal) => Promise<T>,
  policy: RetryPolicy = DEFAULT_RETRY,
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((r) => setTimeout(r, ms)),
): Promise<T> {
  let last: unknown;
  for (let n = 0; n <= policy.retries; n++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), policy.timeoutMs);
    try {
      return await attempt(ctl.signal);
    } catch (e) {
      const transient =
        e instanceof TransientError ||
        (e instanceof Error && e.name === 'AbortError');
      if (!transient) throw e;
      last = e;
      if (n < policy.retries) await sleep(policy.baseDelayMs * 2 ** n);
    } finally {
      clearTimeout(timer);
    }
  }
  throw last instanceof TransientError
    ? last
    : new TransientError('Provider request timed out');
}
