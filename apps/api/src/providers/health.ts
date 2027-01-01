import { Controller, Get, UseGuards } from '@nestjs/common';
import { InternalAccessGuard } from '../review/internal-access.guard.js';
import { metrics } from '../common/metrics.js';

interface State {
  last_success_at?: string;
  last_failure_at?: string;
  last_error_code?: string;
  consecutive_failures: number;
}

// Provider health is tracked from real calls and reported separately from /ready: a provider
// outage never makes the engine (registry methodologies) unready.
// shortcut: per-process memory, passive (no probe calls), so it shows nothing until a call happens.
const states = new Map<string, State>();

export const providerHealth = {
  record(provider: string, ok: boolean, errorCode?: string): void {
    const s = states.get(provider) ?? { consecutive_failures: 0 };
    const now = new Date().toISOString();
    if (ok) {
      s.last_success_at = now;
      s.consecutive_failures = 0;
    } else {
      s.last_failure_at = now;
      s.last_error_code = errorCode;
      s.consecutive_failures += 1;
      metrics.inc('provider_failures_total', {
        provider,
        code: errorCode ?? 'unknown',
      });
    }
    states.set(provider, s);
  },
  snapshot: () => Object.fromEntries(states),
  reset: () => states.clear(),
};

@Controller('internal/providers/health')
@UseGuards(InternalAccessGuard)
export class ProviderHealthController {
  @Get()
  get() {
    return providerHealth.snapshot();
  }
}
