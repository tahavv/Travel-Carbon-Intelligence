import { Controller, Get, Inject } from '@nestjs/common';
import { ApiError } from '../common/errors.js';

export interface ReadinessCheck {
  name: string;
  check: () => Promise<void>;
}
export const READINESS_CHECKS = Symbol('READINESS_CHECKS');

// No endpoint depends on PostgreSQL yet, so no check is registered. Add the database check
// when the first database-backed endpoint lands (T038).
@Controller('ready')
export class ReadyController {
  constructor(
    @Inject(READINESS_CHECKS) private readonly checks: ReadinessCheck[],
  ) {}

  @Get()
  async ready(): Promise<{ status: 'ready'; checks: Record<string, 'ok'> }> {
    const results: Record<string, 'ok'> = {};
    for (const { name, check } of this.checks) {
      try {
        await check();
        results[name] = 'ok';
      } catch {
        throw new ApiError(
          503,
          'INTERNAL_ERROR',
          `Dependency not ready: ${name}`,
        );
      }
    }
    return { status: 'ready', checks: results };
  }
}
