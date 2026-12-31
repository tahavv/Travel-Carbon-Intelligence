import { timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ApiError } from '../common/errors.js';

// /internal/* uses its own credential, separate from public API access. With no token configured
// every internal call is refused.
@Injectable()
export class InternalAuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const expected = process.env.INTERNAL_API_TOKEN;
    const given =
      ctx.switchToHttp().getRequest<Request>().header('x-internal-token') ?? '';
    const ok =
      !!expected &&
      expected.length === given.length &&
      timingSafeEqual(Buffer.from(expected), Buffer.from(given));
    if (!ok)
      throw new ApiError(401, 'UNAUTHORIZED', 'Internal credential required');
    return true;
  }
}
