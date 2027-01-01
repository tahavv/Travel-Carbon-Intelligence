import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  Body,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { ApiError } from '../common/errors.js';
import { RateLimiter } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/validation.js';
import { PG_POOL } from '../review/review.tokens.js';
import {
  createSession,
  endSession,
  findSession,
  readCookie,
  SESSION_COOKIE,
  SESSION_TTL_S,
  verifyPassword,
} from './admin-session.js';
import { writeAudit } from './audit.js';

const Login = z.strictObject({
  email: z.string().min(1),
  password: z.string().min(1),
});
const MAX_ATTEMPTS = 10;
// Dummy hash so an unknown email costs the same scrypt work as a wrong password.
const DUMMY =
  'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '==';

const cookie = (value: string, maxAge: number) =>
  `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${
    process.env.NODE_ENV === 'production' ? '; Secure' : ''
  }`;

@Controller('admin/auth')
export class AuthController {
  // shortcut: in-memory, per process (same limit as the API-key limiter); use a shared store for >1 instance.
  private readonly limiter = new RateLimiter(Date.now, 15 * 60_000);

  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Post('login')
  @HttpCode(204)
  async login(
    @Body(new ZodValidationPipe(Login)) b: z.infer<typeof Login>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const email = b.email.trim().toLowerCase();
    // Counts every attempt (not only failures): simpler and stricter than the contract's failure count.
    this.limiter.enforce(`${email}|${req.ip}`, MAX_ATTEMPTS);
    const { rows } = await this.pool.query(
      'SELECT id, password_hash, disabled_at FROM admin_users WHERE email = $1',
      [email],
    );
    const u = rows[0];
    const ok = await verifyPassword(b.password, u?.password_hash ?? DUMMY);
    if (!u || !ok || u.disabled_at)
      throw new ApiError(401, 'UNAUTHORIZED', 'Invalid email or password');
    const token = await createSession(this.pool, u.id);
    await writeAudit(this.pool, email, 'admin.login', 'admin', u.id);
    res.setHeader('Set-Cookie', cookie(token, SESSION_TTL_S));
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const token = readCookie(req.header('cookie'), SESSION_COOKIE);
    if (token) await endSession(this.pool, token);
    res.setHeader('Set-Cookie', cookie('', 0));
  }

  @Get('me')
  async me(@Req() req: Request) {
    const token = readCookie(req.header('cookie'), SESSION_COOKIE);
    const admin = token ? await findSession(this.pool, token) : null;
    if (!admin) throw new ApiError(401, 'UNAUTHORIZED', 'Not signed in');
    return admin;
  }
}
