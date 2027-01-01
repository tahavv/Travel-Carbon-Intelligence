import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type pg from 'pg';
import { PG_POOL } from '../../review/review.tokens.js';
import { ApiError } from '../errors.js';
import { RateLimiter } from '../rate-limit.js';
import { hashKey } from './api-key.js';

export interface AuthedRequest extends Request {
  clientId?: string;
}

const num = (name: string, dflt: number) => Number(process.env[name]) || dflt;

// Global access control (ADR 0006):
//  /v1/*       needs a valid, unrevoked API key (API_AUTH=off disables this for local development);
//              rate limited per key. Failed key attempts are rate limited per IP.
//  /internal/* has its own credential (InternalAccessGuard); here it is only rate limited per IP.
//  anything else (health, ready, docs) is open.
@Injectable()
export class ApiAccessGuard implements CanActivate {
  private readonly limiter = new RateLimiter();

  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const res = ctx.switchToHttp().getResponse<Response>();
    const path = req.path;
    const guarded = (fn: () => void) => {
      try {
        fn();
      } catch (e) {
        if (e instanceof ApiError && e.code === 'RATE_LIMITED')
          res.setHeader('Retry-After', e.message.match(/(\d+)s/)?.[1] ?? '60');
        throw e;
      }
    };
    if (path.startsWith('/internal/')) {
      guarded(() =>
        this.limiter.enforce(
          `internal:${req.ip}`,
          num('INTERNAL_RATE_LIMIT_PER_MIN', 600),
        ),
      );
      return true;
    }
    if (!path.startsWith('/v1/') || process.env.API_AUTH === 'off') return true;

    const auth = req.header('authorization');
    const key = auth?.startsWith('Bearer ')
      ? auth.slice(7)
      : req.header('x-api-key');
    const { rows } = key
      ? await this.pool.query<{
          id: string;
          client_id: string;
          rate_limit_per_min: number | null;
        }>(
          `SELECT k.id, k.client_id, k.rate_limit_per_min FROM api_keys k
             JOIN api_clients c ON c.id = k.client_id
            WHERE k.key_hash = $1 AND k.revoked_at IS NULL AND c.disabled_at IS NULL`,
          [hashKey(key)],
        )
      : { rows: [] };
    if (!rows[0]) {
      guarded(() =>
        this.limiter.enforce(
          `fail:${req.ip}`,
          num('AUTH_FAIL_LIMIT_PER_MIN', 20),
        ),
      );
      throw new ApiError(401, 'UNAUTHORIZED', 'A valid API key is required');
    }
    guarded(() =>
      this.limiter.enforce(
        `key:${rows[0].id}`,
        rows[0].rate_limit_per_min ?? num('RATE_LIMIT_PER_MIN', 120),
      ),
    );
    req.clientId = rows[0].client_id;
    return true;
  }
}
