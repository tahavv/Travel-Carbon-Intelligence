import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../admin/audit.js';
import { ApiError } from '../common/errors.js';
import { ZodValidationPipe } from '../common/validation.js';
import {
  actorName,
  InternalAccessGuard,
  type ActorRequest,
} from './internal-access.guard.js';
import { OBJECT_STORAGE, type ObjectStorage } from './object-storage.js';
import { uuidParam } from './paging.js';
import { redactJson } from './redact.js';
import { loadDraft } from './run-draft.js';
import { PG_POOL } from './review.tokens.js';

// There is deliberately no field for a replacement value: an admin accepts, rejects or marks unknown.
const Decide = z.strictObject({
  decision: z.enum(['accept', 'reject', 'unknown']),
  note: z.string().max(2000).optional(),
  checks: z.array(z.string().min(1)).optional(),
  expected_version: z.number().int().min(0),
  approver: z.string().min(1).optional(), // service actor only
  approver_type: z.enum(['human', 'ai']).optional(), // service actor only
});

const COLS =
  'candidate_id, decision, approver, approver_type, checks, note, version, decided_at';

@Controller('internal/runs/:id')
@UseGuards(InternalAccessGuard)
export class ValuesController {
  constructor(
    @Inject(PG_POOL) private readonly pool: pg.Pool,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  private async run(id: string) {
    uuidParam(id);
    const { rows } = await this.pool.query(
      'SELECT id, status, output_object_key, validation_flags FROM extraction_runs WHERE id = $1',
      [id],
    );
    if (!rows.length)
      throw new ApiError(404, 'NOT_FOUND', 'Unknown extraction run');
    return rows[0] as {
      status: string;
      output_object_key: string | null;
      validation_flags: { candidate_id: string | null }[];
    };
  }

  @Get('values')
  async list(@Param('id') id: string) {
    const run = await this.run(id);
    const cands = await loadDraft(this.storage, run.output_object_key);
    const decisions = await this.pool.query(
      `SELECT ${COLS} FROM value_decisions WHERE run_id = $1`,
      [id],
    );
    const byId = new Map(decisions.rows.map((d) => [d.candidate_id, d]));
    return redactJson({
      items: cands.map((c) => ({
        candidate_id: c.candidate_id,
        kind: c.kind,
        value: c.value ?? null,
        unit: c.unit ?? null,
        meaning: c.meaning ?? null,
        conditions: c.conditions ?? null,
        evidence: c.evidence ?? [],
        flags: (run.validation_flags ?? []).filter(
          (f) => f.candidate_id === c.candidate_id,
        ),
        decision: byId.get(c.candidate_id) ?? null,
      })),
    });
  }

  @Put('values/:candidateId/decision')
  async decide(
    @Param('id') id: string,
    @Param('candidateId') candidateId: string,
    @Body(new ZodValidationPipe(Decide)) b: z.infer<typeof Decide>,
    @Req() req: ActorRequest,
  ) {
    const admin = req.actor.kind === 'admin';
    const approver = admin ? actorName(req.actor) : b.approver;
    const type = admin ? 'human' : b.approver_type;
    if (!approver || !type)
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'approver and approver_type are required for a service caller',
      );
    const checks = b.checks?.length
      ? b.checks
      : type === 'human'
        ? ['evidence reviewed']
        : [];
    if (type === 'ai' && checks.length === 0)
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'An AI approver must list its checks',
      );

    const run = await this.run(id);
    if (run.status !== 'review')
      throw new ApiError(
        409,
        'STATE_CONFLICT',
        `Values can be decided only while the run is in review (is ${run.status})`,
      );
    const cands = await loadDraft(this.storage, run.output_object_key);
    if (!cands.some((c) => c.candidate_id === candidateId))
      throw new ApiError(404, 'NOT_FOUND', 'Unknown candidate');

    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const locked = await c.query(
        'SELECT status FROM extraction_runs WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (locked.rows[0].status !== 'review')
        throw new ApiError(409, 'STATE_CONFLICT', 'Run is no longer in review');
      const cur = (
        await c.query(
          `SELECT ${COLS} FROM value_decisions WHERE run_id = $1 AND candidate_id = $2`,
          [id, candidateId],
        )
      ).rows[0];
      if ((cur?.version ?? 0) !== b.expected_version)
        throw new ApiError(
          409,
          'STATE_CONFLICT',
          'The value was decided by someone else',
          [{ current: cur ?? null }],
        );
      const { rows } = await c.query(
        `INSERT INTO value_decisions (run_id, candidate_id, decision, approver, approver_type, checks, note, version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,1)
         ON CONFLICT (run_id, candidate_id) DO UPDATE SET decision = $3, approver = $4, approver_type = $5,
           checks = $6, note = $7, version = value_decisions.version + 1, decided_at = now()
         RETURNING ${COLS}`,
        [id, candidateId, b.decision, approver, type, checks, b.note ?? null],
      );
      const all = await c.query(
        'SELECT decision FROM value_decisions WHERE run_id = $1',
        [id],
      );
      let runStatus = 'review';
      if (all.rowCount === cands.length) {
        runStatus = all.rows.some((r) => r.decision === 'accept')
          ? 'approved'
          : 'rejected';
        await c.query('UPDATE extraction_runs SET status = $2 WHERE id = $1', [
          id,
          runStatus,
        ]);
      }
      await writeAudit(c, approver, 'value.decide', 'run', id, {
        candidate_id: candidateId,
        decision: b.decision,
        version: rows[0].version,
        approver_type: type,
        run_status: runStatus,
      });
      await c.query('COMMIT');
      return rows[0];
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }
}
