import type { ErrorCode, ItemResult } from '@travel-emissions/contracts';
import type { ProviderOutcome } from './provider-adapter.js';

// unsupported = provider answered but has no estimate for this input.
// unavailable = we could not get an answer. Neither ever becomes a number.
export function mapProviderError(o: Extract<ProviderOutcome, { ok: false }>): {
  status: ItemResult['status'];
  code: ErrorCode;
  message: string;
} {
  switch (o.kind) {
    case 'invalid':
      return { status: 'failed', code: 'INVALID_INPUT', message: o.message };
    case 'unsupported':
      return {
        status: 'unsupported',
        code: 'UNSUPPORTED_INPUT_COMBINATION',
        message: o.message,
      };
    case 'unavailable':
      return {
        status: 'unavailable',
        code: 'PROVIDER_UNAVAILABLE',
        message: o.message,
      };
  }
}
