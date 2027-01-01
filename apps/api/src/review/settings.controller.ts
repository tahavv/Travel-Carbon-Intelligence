import {
  Body,
  Controller,
  Get,
  Inject,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../admin/audit.js';
import { ZodValidationPipe } from '../common/validation.js';
import {
  actorName,
  InternalAccessGuard,
  type ActorRequest,
} from './internal-access.guard.js';
import { PG_POOL } from './review.tokens.js';
import { allowedSettings, readSettings, validateSettings } from './settings.js';

// Values are checked by validateSettings (allow-lists, ranges); unknown keys are refused there.
const PatchBody = z.record(z.string(), z.unknown());

@Controller('internal/settings')
@UseGuards(InternalAccessGuard)
export class SettingsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get()
  async get() {
    return {
      values: await readSettings(this.pool),
      allowed: allowedSettings(),
    };
  }

  // Only affects runs created afterwards: running runs keep their snapshot.
  @Patch()
  async patch(
    @Body(new ZodValidationPipe(PatchBody)) body: z.infer<typeof PatchBody>,
    @Req() req: ActorRequest,
  ) {
    const changes = validateSettings(body);
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const old = await readSettings(c);
      for (const [k, v] of Object.entries(changes)) {
        const before = (old as Record<string, unknown>)[k];
        if (JSON.stringify(before) === JSON.stringify(v)) continue;
        await c.query(
          `INSERT INTO pipeline_settings (key, value) VALUES ($1, $2::jsonb)
           ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_at = now()`,
          [k, JSON.stringify(v)],
        );
        await writeAudit(
          c,
          actorName(req.actor),
          'setting.change',
          'setting',
          k,
          { old: before, new: v },
        );
      }
      const values = await readSettings(c);
      await c.query('COMMIT');
      return { values, allowed: allowedSettings() };
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }
}
