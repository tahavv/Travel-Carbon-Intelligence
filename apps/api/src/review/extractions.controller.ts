import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type pg from 'pg';
import { z } from 'zod';
import { ApiError } from '../common/errors.js';
import { ZodValidationPipe } from '../common/validation.js';
import {
  actorName,
  InternalAccessGuard,
  type ActorRequest,
} from './internal-access.guard.js';
import { writeAudit } from '../admin/audit.js';
import { runSnapshot } from './settings.js';
import { PG_POOL } from './review.tokens.js';

export const RunSettingsBody = z.strictObject({
  model: z.string().optional(),
  prompt_version: z.string().optional(),
  ocr_enabled: z.boolean().optional(),
  topic_keywords: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  max_chunks: z.number().int().min(1).max(500).optional(),
  max_estimated_tokens: z.number().int().min(1000).max(5_000_000).optional(),
});
const Create = z.strictObject({
  source_document_id: z.uuid(),
  settings: RunSettingsBody.optional(),
});

@Controller('internal/extractions')
@UseGuards(InternalAccessGuard)
export class ExtractionsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  // Queues a run for the Python worker, which polls extraction_runs. It never publishes.
  @Post()
  @HttpCode(202)
  async queue(
    @Body(new ZodValidationPipe(Create)) b: z.infer<typeof Create>,
    @Req() req: ActorRequest,
  ) {
    const src = await this.pool.query(
      'SELECT license_review_status FROM source_documents WHERE id = $1',
      [b.source_document_id],
    );
    if (!src.rowCount)
      throw new ApiError(404, 'NOT_FOUND', 'Unknown source document');
    if (src.rows[0].license_review_status === 'rejected')
      throw new ApiError(409, 'STATE_CONFLICT', 'Source licence was rejected');
    const settings = await runSnapshot(this.pool, b.settings);
    const actor = actorName(req.actor);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'INSERT INTO extraction_runs (source_document_id, settings, created_by) VALUES ($1,$2,$3) RETURNING *',
        [b.source_document_id, JSON.stringify(settings), actor],
      );
      await writeAudit(client, actor, 'run.start', 'run', rows[0].id, {
        source_document_id: b.source_document_id,
        settings,
      });
      await client.query('COMMIT');
      return rows[0];
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    if (!z.uuid().safeParse(id).success)
      throw new ApiError(400, 'INVALID_INPUT', 'id must be a uuid');
    const { rows } = await this.pool.query(
      'SELECT * FROM extraction_runs WHERE id = $1',
      [id],
    );
    if (!rows.length)
      throw new ApiError(404, 'NOT_FOUND', 'Unknown extraction run');
    return rows[0];
  }
}
