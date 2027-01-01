import { timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import type pg from 'pg';
import {
  findSession,
  readCookie,
  SESSION_COOKIE,
} from '../admin/admin-session.js';
import { ApiError } from '../common/errors.js';
import { PG_POOL } from './review.tokens.js';

export type Actor =
  { kind: 'service' } | { kind: 'admin'; id: string; name: string };
export type ActorRequest = Request & { actor: Actor };

// /internal/* accepts the service token (scripts, delegated agents) or an admin session cookie
// (console). With neither valid every call is refused.
@Injectable()
export class InternalAccessGuard implements CanActivate {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<ActorRequest>();
    const expected = process.env.INTERNAL_API_TOKEN;
    const given = req.header('x-internal-token') ?? '';
    if (
      expected &&
      expected.length === given.length &&
      timingSafeEqual(Buffer.from(expected), Buffer.from(given))
    ) {
      req.actor = { kind: 'service' };
      return true;
    }
    const token = readCookie(req.header('cookie'), SESSION_COOKIE);
    const admin = token ? await findSession(this.pool, token) : null;
    if (!admin)
      throw new ApiError(401, 'UNAUTHORIZED', 'Internal credential required');
    req.actor = { kind: 'admin', id: admin.id, name: admin.display_name };
    return true;
  }
}

export const actorName = (a: Actor) =>
  a.kind === 'admin' ? a.name : 'service';
