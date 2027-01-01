import { Controller, Get, Header, Inject, UseGuards } from '@nestjs/common';
import type pg from 'pg';
import { metrics } from '../common/metrics.js';
import { InternalAccessGuard } from './internal-access.guard.js';
import { PG_POOL } from './review.tokens.js';

@Controller('internal/metrics')
@UseGuards(InternalAccessGuard)
export class MetricsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  // Extraction outcomes are read from the database so they cover the Python worker too.
  @Get()
  @Header('content-type', 'text/plain; version=0.0.4')
  async scrape(): Promise<string> {
    const { rows } = await this.pool.query<{ status: string; n: number }>(
      'SELECT status, count(*)::int AS n FROM extraction_runs GROUP BY status',
    );
    const n = Object.fromEntries(
      ['queued', 'running', 'failed', 'review', 'approved', 'rejected'].map(
        (st) => [st, 0],
      ),
    );
    for (const r of rows) n[r.status] = r.n;
    return metrics.render(
      Object.fromEntries(
        Object.entries(n).map(([st, v]) => [
          `extraction_runs{status="${st}"}`,
          v,
        ]),
      ),
    );
  }
}
