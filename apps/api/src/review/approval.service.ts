import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { writeAudit } from '../admin/audit.js';
import { ApiError } from '../common/errors.js';
import { OBJECT_STORAGE, type ObjectStorage } from './object-storage.js';
import { undecidedCandidates } from './run-draft.js';
import { PG_POOL } from './review.tokens.js';

export type ApproverType = 'human' | 'ai';

// The only place a release can become approved. Requires: status `review`, an `approve` decision from a
// named reviewer (human or delegated AI), an approved/restricted licence and a passing CI result.
// Every change and its audit row commit together.
@Injectable()
export class ApprovalService {
  constructor(
    @Inject(PG_POOL) private readonly pool: pg.Pool,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  private async tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(c);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }

  private async release(id: string) {
    const { rows } = await this.pool.query(
      'SELECT * FROM methodology_releases WHERE id = $1',
      [id],
    );
    if (!rows.length) throw new ApiError(404, 'NOT_FOUND', 'Unknown release');
    return rows[0] as { status: string; license_review_status: string };
  }

  async list(status?: string) {
    const { rows } = await this.pool.query(
      `SELECT r.id, m.key AS methodology, r.release, r.status, r.license_review_status, r.approved_at, r.approved_by,
              r.created_at, d.decision AS latest_decision, d.reviewer AS latest_reviewer,
              d.extraction_run_id AS latest_run_id, d.created_at AS latest_decision_at
       FROM methodology_releases r JOIN methodologies m ON m.id = r.methodology_id
       LEFT JOIN LATERAL (SELECT * FROM review_decisions d WHERE d.methodology_release_id = r.id
                          ORDER BY d.created_at DESC LIMIT 1) d ON true
       WHERE ($1::text IS NULL OR r.status = $1) ORDER BY r.created_at DESC`,
      [status ?? null],
    );
    return { items: rows };
  }

  async submitForReview(id: string, actor: string) {
    const r = await this.release(id);
    if (r.status !== 'draft')
      throw new ApiError(
        409,
        'STATE_CONFLICT',
        `Only a draft can be submitted (is ${r.status})`,
      );
    await this.tx(async (c) => {
      await c.query(
        "UPDATE methodology_releases SET status = 'review' WHERE id = $1",
        [id],
      );
      await writeAudit(c, actor, 'release.decide', 'release', id, {
        step: 'submit_for_review',
      });
    });
    return { id, status: 'review' };
  }

  async recordDecision(
    id: string,
    reviewer: string,
    decision: 'approve' | 'reject' | 'request_changes',
    notes: string | undefined,
    extractionRunId: string | undefined,
    approverType: ApproverType = 'human',
    checks: string[] = [],
    actor = reviewer,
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
    if (approverType === 'ai' && checks.length === 0)
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'An AI approver must list its checks',
      );
    if (decision === 'approve') {
      const undecided = await undecidedCandidates(
        this.pool,
        this.storage,
        extractionRunId,
      );
      if (undecided.length)
        throw new ApiError(
          409,
          'STATE_CONFLICT',
          `${undecided.length} value(s) of the run are still undecided`,
          undecided.map((candidate_id) => ({ candidate_id })),
        );
    }
    await this.tx(async (c) => {
      await c.query(
        'INSERT INTO review_decisions (extraction_run_id, methodology_release_id, reviewer, decision, notes, approver_type, checks) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [
          extractionRunId,
          id,
          reviewer,
          decision,
          notes ?? null,
          approverType,
          checks,
        ],
      );
      await writeAudit(c, actor, 'release.decide', 'release', id, {
        decision,
        reviewer,
        approver_type: approverType,
        extraction_run_id: extractionRunId,
      });
    });
    return { id, decision };
  }

  async publish(id: string, ciPassed: boolean, actor = 'service') {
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
    await this.tx(async (c) => {
      await c.query(
        "UPDATE methodology_releases SET status = 'approved', approved_at = now(), approved_by = $2 WHERE id = $1",
        [id, d.rows[0].reviewer],
      );
      await writeAudit(c, actor, 'release.publish', 'release', id, {
        approved_by: d.rows[0].reviewer,
      });
    });
    return { id, status: 'approved', approved_by: d.rows[0].reviewer };
  }
}
