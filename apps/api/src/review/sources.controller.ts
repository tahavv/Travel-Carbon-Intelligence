import { createHash } from 'node:crypto';
import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  UseGuards,
} from '@nestjs/common';
import type pg from 'pg';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/validation.js';
import { decodeUpload } from './uploads.js';
import { PG_POOL } from './review.tokens.js';
import { InternalAuthGuard } from './internal-auth.guard.js';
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
@UseGuards(InternalAuthGuard)
export class SourcesController {
  constructor(
    @Inject(PG_POOL) private readonly pool: pg.Pool,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  // Registers a source: checksum, original kept in object storage, licence state recorded.
  // The same bytes registered twice return the existing record.
  @Post()
  @HttpCode(200)
  async register(@Body(new ZodValidationPipe(Body_)) b: Input) {
    const data = decodeUpload(b.media_type, b.content_base64);
    const checksum = createHash('sha256').update(data).digest('hex');
    const existing = await this.pool.query(
      'SELECT * FROM source_documents WHERE checksum_sha256 = $1',
      [checksum],
    );
    if (existing.rowCount) return { ...existing.rows[0], created: false };
    const key = `source-documents/${checksum}/${b.filename}`;
    await this.storage.put(key.replace(/^source-documents\//, ''), data);
    const { rows } = await this.pool.query(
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
    return { ...rows[0], created: true };
  }
}
