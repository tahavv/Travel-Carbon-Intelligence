import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { ApiError } from '../common/errors.js';
import { PG_POOL } from './review.tokens.js';

// The only place a release can become approved. Requires: status `review`, an `approve` decision from a
// named reviewer (human or delegated AI), an approved/restricted licence and a passing CI result.
@Injectable()
export class ApprovalService {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  private async release(id: string) {
    const { rows } = await this.pool.query(
      'SELECT * FROM methodology_releases WHERE id = $1',
      [id],
    );
    if (!rows.length) throw new ApiError(404, 'NOT_FOUND', 'Unknown release');
    return rows[0] as { status: string; license_review_status: string };
  }

  async submitForReview(id: string) {
    const r = await this.release(id);
    if (r.status !== 'draft')
      throw new ApiError(
        409,
        'STATE_CONFLICT',
        `Only a draft can be submitted (is ${r.status})`,
      );
    await this.pool.query(
      "UPDATE methodology_releases SET status = 'review' WHERE id = $1",
      [id],
    );
    return { id, status: 'review' };
  }

  async recordDecision(
    id: string,
    reviewer: string,
    decision: 'approve' | 'reject' | 'request_changes',
    notes?: string,
    extractionRunId?: string,
  ) {
    const r = await this.release(id);
    if (r.status !== 'review')
      throw new ApiError(
        409,
        'STATE_CONFLICT',
        `Decisions apply to releases in review (is ${r.status})`,
      );
    if (!extractionRunId)
      throw new ApiError(400, 'INVALID_INPUT', 'extraction_run_id is required');
    await this.pool.query(
      'INSERT INTO review_decisions (extraction_run_id, methodology_release_id, reviewer, decision, notes) VALUES ($1,$2,$3,$4,$5)',
      [extractionRunId, id, reviewer, decision, notes ?? null],
    );
    return { id, decision };
  }

  async publish(id: string, ciPassed: boolean) {
    const r = await this.release(id);
    if (r.status !== 'review')
      throw new ApiError(
        409,
        'STATE_CONFLICT',
        `Only a release in review can be published (is ${r.status})`,
      );
    if (!ciPassed)
      throw new ApiError(
        409,
        'STATE_CONFLICT',
        'A passing CI result is required',
      );
    if (!['approved', 'restricted'].includes(r.license_review_status))
      throw new ApiError(
        409,
        'STATE_CONFLICT',
        'Licence review must be approved or restricted',
      );
    const d = await this.pool.query(
      "SELECT reviewer FROM review_decisions WHERE methodology_release_id = $1 AND decision = 'approve' ORDER BY created_at DESC LIMIT 1",
      [id],
    );
    const rejected = await this.pool.query(
      "SELECT 1 FROM review_decisions WHERE methodology_release_id = $1 AND decision <> 'approve' AND created_at > (SELECT COALESCE(MAX(created_at), 'epoch') FROM review_decisions WHERE methodology_release_id = $1 AND decision = 'approve')",
      [id],
    );
    if (!d.rowCount || rejected.rowCount)
      throw new ApiError(
        409,
        'STATE_CONFLICT',
        'No standing approval decision',
      );
    await this.pool.query(
      "UPDATE methodology_releases SET status = 'approved', approved_at = now(), approved_by = $2 WHERE id = $1",
      [id, d.rows[0].reviewer],
    );
    return { id, status: 'approved', approved_by: d.rows[0].reviewer };
  }
}
