import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import type pg from 'pg';
import { ApiError } from '../common/errors.js';
import { InternalAccessGuard } from './internal-access.guard.js';
import { pageOf, paging } from './paging.js';
import { PG_POOL } from './review.tokens.js';

const ACTIONS = [
  'source.upload',
  'run.start',
  'run.cancel',
  'run.retry',
  'run.rerun',
  'value.decide',
  'release.decide',
  'release.publish',
  'setting.change',
  'admin.login',
];

@Controller('internal/audit')
@UseGuards(InternalAccessGuard)
export class AuditController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get()
  async list(@Query() q: Record<string, string>) {
    const { limit, cursor } = paging(q);
    if (q.action !== undefined && !ACTIONS.includes(q.action))
      throw new ApiError(
        400,
        'INVALID_INPUT',
        `action must be one of ${ACTIONS.join(', ')}`,
      );
    // ids are bigint: cursor id is carried as text in `id` and compared numerically
    const { rows } = await this.pool.query(
      `SELECT id::text AS id, actor, action, object_type, object_id, details, at, at::text AS _t FROM admin_audit_log
       WHERE ($1::text IS NULL OR action = $1) AND ($2::text IS NULL OR object_type = $2) AND ($3::text IS NULL OR object_id = $3)
         AND ($4::timestamptz IS NULL OR (at, id) < ($4, $5::bigint))
       ORDER BY at DESC, id DESC LIMIT $6`,
      [
        q.action ?? null,
        q.object_type ?? null,
        q.object_id ?? null,
        cursor?.t ?? null,
        cursor?.id ?? null,
        limit + 1,
      ],
    );
    return pageOf(rows, limit);
  }
}
