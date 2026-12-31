import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import type pg from 'pg';
import { z } from 'zod';
import { ApiError } from '../common/errors.js';
import { ZodValidationPipe } from '../common/validation.js';
import { InternalAuthGuard } from './internal-auth.guard.js';
import { PG_POOL } from './review.tokens.js';

const Create = z.strictObject({ source_document_id: z.uuid() });

@Controller('internal/extractions')
@UseGuards(InternalAuthGuard)
export class ExtractionsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  // Queues a run for the Python worker, which polls extraction_runs. It never publishes.
  @Post()
  @HttpCode(202)
  async queue(@Body(new ZodValidationPipe(Create)) b: z.infer<typeof Create>) {
    const src = await this.pool.query(
      'SELECT license_review_status FROM source_documents WHERE id = $1',
      [b.source_document_id],
    );
    if (!src.rowCount)
      throw new ApiError(404, 'NOT_FOUND', 'Unknown source document');
    if (src.rows[0].license_review_status === 'rejected')
      throw new ApiError(409, 'STATE_CONFLICT', 'Source licence was rejected');
    const { rows } = await this.pool.query(
      'INSERT INTO extraction_runs (source_document_id) VALUES ($1) RETURNING *',
      [b.source_document_id],
    );
    return rows[0];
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
