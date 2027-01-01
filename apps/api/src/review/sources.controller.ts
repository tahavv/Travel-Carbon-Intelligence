import { createHash } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type pg from 'pg';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/validation.js';
import { decodeUpload } from './uploads.js';
import { PG_POOL } from './review.tokens.js';
import {
  actorName,
  InternalAccessGuard,
  type ActorRequest,
} from './internal-access.guard.js';
import { writeAudit } from '../admin/audit.js';
import { ApiError } from '../common/errors.js';
import { pageOf, paging, uuidParam } from './paging.js';
import { OBJECT_STORAGE, type ObjectStorage } from './object-storage.js';

const Body_ = z.strictObject({
  publisher: z.string().min(1),
  title: z.string().min(1),
  publication_year: z.number().int().nullable().optional(),
  source_url: z.string().nullable().optional(),
  media_type: z.enum(['pdf', 'xlsx', 'csv', 'html']),
  filename: z.string().regex(/^[\w.-]{1,100}$/, 'plain file name'),
  license_identifier: z.string().nullable().optional(),
  license_url: z.string().nullable().optional(),
  license_review_status: z
    .enum(['pending', 'approved', 'restricted', 'rejected'])
    .default('pending'),
  content_base64: z.string().min(1),
});
type Input = z.infer<typeof Body_>;

@Controller('internal/sources')
@UseGuards(InternalAccessGuard)
export class SourcesController {
  constructor(
    @Inject(PG_POOL) private readonly pool: pg.Pool,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  // Registers a source: checksum, original kept in object storage, licence state recorded.
  // The same bytes registered twice return the existing record.
  @Post()
  @HttpCode(200)
  async register(
    @Body(new ZodValidationPipe(Body_)) b: Input,
    @Req() req: ActorRequest,
  ) {
    const data = decodeUpload(b.media_type, b.content_base64);
    const checksum = createHash('sha256').update(data).digest('hex');
    const existing = await this.pool.query(
      'SELECT * FROM source_documents WHERE checksum_sha256 = $1',
      [checksum],
    );
    if (existing.rowCount) return { ...existing.rows[0], created: false };
    const key = `source-documents/${checksum}/${b.filename}`;
    await this.storage.put(key.replace(/^source-documents\//, ''), data);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO source_documents (publisher, title, publication_year, source_url, object_key, checksum_sha256, media_type,
         license_identifier, license_url, license_review_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [
          b.publisher,
          b.title,
          b.publication_year ?? null,
          b.source_url ?? null,
          key,
          checksum,
          b.media_type,
          b.license_identifier ?? null,
          b.license_url ?? null,
          b.license_review_status,
        ],
      );
      await writeAudit(
        client,
        actorName(req.actor),
        'source.upload',
        'source',
        rows[0].id,
        {
          title: b.title,
          checksum,
        },
      );
      await client.query('COMMIT');
      return { ...rows[0], created: true };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  @Get()
  async list(@Query() q: Record<string, string>) {
    const { limit, cursor } = paging(q);
    const { rows } = await this.pool.query(
      `SELECT s.id, s.publisher, s.title, s.media_type, s.checksum_sha256, s.license_review_status, s.created_at, s.created_at::text AS _t,
              (SELECT count(*)::int FROM extraction_runs r WHERE r.source_document_id = s.id) AS run_count
       FROM source_documents s
       WHERE ($1::timestamptz IS NULL OR (s.created_at, s.id) < ($1, $2::uuid))
       ORDER BY s.created_at DESC, s.id DESC LIMIT $3`,
      [cursor?.t ?? null, cursor?.id ?? null, limit + 1],
    );
    return pageOf(rows, limit);
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    uuidParam(id);
    const s = await this.pool.query(
      'SELECT * FROM source_documents WHERE id = $1',
      [id],
    );
    if (!s.rowCount)
      throw new ApiError(404, 'NOT_FOUND', 'Unknown source document');
    const runs = await this.pool.query(
      'SELECT id, status, created_at FROM extraction_runs WHERE source_document_id = $1 ORDER BY created_at DESC',
      [id],
    );
    return { ...s.rows[0], runs: runs.rows };
  }
}
