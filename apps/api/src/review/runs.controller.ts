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
import { writeAudit, type AuditAction } from '../admin/audit.js';
import { ApiError } from '../common/errors.js';
import { ZodValidationPipe } from '../common/validation.js';
import { RunSettingsBody } from './extractions.controller.js';
import {
  actorName,
  InternalAccessGuard,
  type ActorRequest,
} from './internal-access.guard.js';
import { OBJECT_STORAGE, type ObjectStorage } from './object-storage.js';
import { pageOf, paging, uuidParam } from './paging.js';
import { redact, redactJson } from './redact.js';
import { loadDraft } from './run-draft.js';
import { PG_POOL } from './review.tokens.js';
import { mergeSnapshot, type RunSettings } from './settings.js';

export const RUN_STATUSES = [
  'queued',
  'running',
  'failed',
  'review',
  'approved',
  'rejected',
  'cancelled',
];
const WORKER_STAGES = ['upload', 'parse', 'extract', 'validate', 'draft'];
const WORKER_FRESH_S = 30;
const LLM_PAGE_CHARS = 100_000;

export const runSelect = `r.id, r.source_document_id, r.status, r.settings, r.parent_run_id, r.created_by, r.created_at,
  r.started_at, r.completed_at, r.error_summary, r.cancel_requested_at IS NOT NULL AS cancel_requested,
  CASE WHEN r.status = 'queued' THEN extract(epoch FROM now() - r.created_at)::int END AS queued_for_s,
  r.created_at::text AS _t`;

const Rerun = z.strictObject({ settings: RunSettingsBody });

interface Stage {
  stage: string;
  status: string;
  started_at: string | null;
  ended_at: string | null;
  duration_ms: number | null;
  details: Record<string, unknown>;
}

@Controller('internal/runs')
@UseGuards(InternalAccessGuard)
export class RunsController {
  constructor(
    @Inject(PG_POOL) private readonly pool: pg.Pool,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  @Get()
  async list(@Query() q: Record<string, string>) {
    const { limit, cursor } = paging(q);
    if (q.status !== undefined && !RUN_STATUSES.includes(q.status))
      throw new ApiError(
        400,
        'INVALID_INPUT',
        `status must be one of ${RUN_STATUSES.join(', ')}`,
      );
    if (q.source_id !== undefined) uuidParam(q.source_id);
    const { rows } = await this.pool.query(
      `SELECT ${runSelect}, s.title AS source_title FROM extraction_runs r
       JOIN source_documents s ON s.id = r.source_document_id
       WHERE ($1::text IS NULL OR r.status = $1) AND ($2::uuid IS NULL OR r.source_document_id = $2)
         AND ($3::timestamptz IS NULL OR (r.created_at, r.id) < ($3, $4::uuid))
       ORDER BY r.created_at DESC, r.id DESC LIMIT $5`,
      [
        q.status ?? null,
        q.source_id ?? null,
        cursor?.t ?? null,
        cursor?.id ?? null,
        limit + 1,
      ],
    );
    const hb = await this.pool.query(
      `SELECT max(seen_at) AS last, coalesce(max(seen_at) > now() - make_interval(secs => $1), false) AS ok
       FROM worker_heartbeats`,
      [WORKER_FRESH_S],
    );
    return {
      ...pageOf(rows, limit),
      worker: { available: hb.rows[0].ok, last_seen_at: hb.rows[0].last },
    };
  }

  // Declared before ':id' so "compare" is not read as an id.
  @Get('compare')
  async compare(@Query('a') a?: string, @Query('b') b?: string) {
    if (!a || !b)
      throw new ApiError(400, 'INVALID_INPUT', 'a and b run ids are required');
    const [ra, rb] = [await this.runRow(a), await this.runRow(b)];
    if (ra.source_document_id !== rb.source_document_id)
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'Runs must be of the same source document',
      );
    const [ca, cb] = [
      await loadDraft(this.storage, ra.output_object_key),
      await loadDraft(this.storage, rb.output_object_key),
    ];
    const keyOf = (c: (typeof ca)[number]) =>
      JSON.stringify([
        c.kind,
        c.meaning ?? null,
        c.unit ?? null,
        sortKeys(c.conditions ?? null),
      ]);
    const mb = new Map(cb.map((c) => [keyOf(c), c]));
    const used = new Set<string>();
    const rows = ca.map((x) => {
      const y = mb.get(keyOf(x));
      if (y) used.add(keyOf(x));
      return row(x, y);
    });
    for (const y of cb) if (!used.has(keyOf(y))) rows.push(row(undefined, y));
    return { rows };
  }

  @Get(':id')
  async detail(@Param('id') id: string) {
    const r = await this.runRow(id);
    const src = await this.pool.query(
      'SELECT id, title, publisher, license_review_status FROM source_documents WHERE id = $1',
      [r.source_document_id],
    );
    const st = await this.pool.query(
      `SELECT stage, status, started_at, ended_at, details,
              (extract(epoch FROM ended_at - started_at) * 1000)::int AS duration_ms
       FROM extraction_run_stages WHERE run_id = $1`,
      [id],
    );
    const stored = new Map(st.rows.map((s) => [s.stage, s]));
    const dead = r.status === 'failed' || r.status === 'cancelled';
    const stages: Stage[] = WORKER_STAGES.map((stage) => {
      const s = stored.get(stage);
      return {
        stage,
        status: s ? s.status : dead ? 'skipped' : 'waiting',
        started_at: s?.started_at ?? null,
        ended_at: s?.ended_at ?? null,
        duration_ms: s?.duration_ms ?? null,
        details: s?.details ?? {},
      };
    });
    stages.push(await this.reviewStage(r), await this.publishStage(r));
    return redactJson({
      id: r.id,
      source: src.rows[0],
      status: r.status,
      settings: r.settings,
      parent_run_id: r.parent_run_id,
      created_by: r.created_by,
      created_at: r.created_at,
      started_at: r.started_at,
      completed_at: r.completed_at,
      queued_for_s: r.status === 'queued' ? r.queued_for_s : null,
      error_summary: r.error_summary,
      cancel_requested: r.cancel_requested,
      stages,
    });
  }

  @Get(':id/logs')
  async logs(@Param('id') id: string, @Query() q: Record<string, string>) {
    await this.runRow(id);
    const after = q.after === undefined ? 0 : Number(q.after);
    const limit = q.limit === undefined ? 200 : Number(q.limit);
    if (!Number.isInteger(after) || after < 0)
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'after must be a non-negative integer',
      );
    if (!Number.isInteger(limit) || limit < 1 || limit > 500)
      throw new ApiError(400, 'INVALID_INPUT', 'limit must be 1 to 500');
    if (q.stage !== undefined && !WORKER_STAGES.includes(q.stage))
      throw new ApiError(
        400,
        'INVALID_INPUT',
        `stage must be one of ${WORKER_STAGES.join(', ')}`,
      );
    const { rows } = await this.pool.query(
      `SELECT seq::int AS seq, stage, level, message, at FROM extraction_run_logs
       WHERE run_id = $1 AND seq > $2 AND ($3::text IS NULL OR stage = $3) ORDER BY seq LIMIT $4`,
      [id, after, q.stage ?? null, limit],
    );
    const items = rows.map((r) => ({ ...r, message: redact(r.message) }));
    return {
      items,
      last_seq: items.length ? items[items.length - 1]!.seq : after,
    };
  }

  // A large body is returned a page of characters at a time (`offset`, `limit`); redaction runs on the
  // whole body first so a secret cannot straddle a page boundary.
  @Get(':id/llm/:n/:part')
  async llm(
    @Param('id') id: string,
    @Param('n') n: string,
    @Param('part') part: string,
    @Query() q: Record<string, string>,
  ) {
    const r = await this.runRow(id);
    if (part !== 'request' && part !== 'response')
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'part must be request or response',
      );
    const num = Number(n);
    const offset = q.offset === undefined ? 0 : Number(q.offset);
    const limit = q.limit === undefined ? LLM_PAGE_CHARS : Number(q.limit);
    if (
      !Number.isInteger(num) ||
      num < 1 ||
      !Number.isInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 1_000_000
    )
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'n, offset and limit must be positive integers',
      );
    const { rows } = await this.pool.query(
      "SELECT details FROM extraction_run_stages WHERE run_id = $1 AND stage = 'extract'",
      [r.id],
    );
    const call = (
      rows[0]?.details?.calls as
        { n: number; request_key: string; response_key: string }[] | undefined
    )?.find((c) => c.n === num);
    if (!call) throw new ApiError(404, 'NOT_FOUND', 'Unknown LLM call');
    const raw = (
      await this.storage.get(
        part === 'request' ? call.request_key : call.response_key,
      )
    ).toString('utf8');
    let text: string;
    try {
      text = JSON.stringify(redactJson(JSON.parse(raw)), null, 2);
    } catch {
      text = redact(raw);
    }
    const slice = text.slice(offset, offset + limit);
    return {
      n: num,
      part,
      total_chars: text.length,
      offset,
      body: slice,
      next_offset: offset + limit < text.length ? offset + limit : null,
    };
  }

  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@Param('id') id: string, @Req() req: ActorRequest) {
    await this.runRow(id);
    return this.inTx(async (c) => {
      const q = await c.query(
        "UPDATE extraction_runs SET status = 'cancelled', completed_at = now() WHERE id = $1 AND status = 'queued' RETURNING id",
        [id],
      );
      let out: { id: string; status: string; cancel_requested?: boolean };
      if (q.rowCount) out = { id, status: 'cancelled' };
      else {
        const u = await c.query(
          "UPDATE extraction_runs SET cancel_requested_at = coalesce(cancel_requested_at, now()) WHERE id = $1 AND status = 'running' RETURNING id",
          [id],
        );
        if (!u.rowCount)
          throw new ApiError(
            409,
            'STATE_CONFLICT',
            'Only a queued or running run can be cancelled',
          );
        out = { id, status: 'running', cancel_requested: true };
      }
      await writeAudit(c, actorName(req.actor), 'run.cancel', 'run', id, {
        result: out.status,
      });
      return out;
    });
  }

  @Post(':id/retry')
  @HttpCode(202)
  async retry(@Param('id') id: string, @Req() req: ActorRequest) {
    const r = await this.runRow(id);
    if (r.status !== 'failed' && r.status !== 'cancelled')
      throw new ApiError(
        409,
        'STATE_CONFLICT',
        `Only a failed or cancelled run can be retried (is ${r.status})`,
      );
    return this.spawn(r, r.settings as RunSettings, 'run.retry', req);
  }

  @Post(':id/rerun')
  @HttpCode(202)
  async rerun(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(Rerun)) b: z.infer<typeof Rerun>,
    @Req() req: ActorRequest,
  ) {
    const r = await this.runRow(id);
    if (r.status === 'queued' || r.status === 'running')
      throw new ApiError(
        409,
        'STATE_CONFLICT',
        `A ${r.status} run cannot be rerun yet`,
      );
    return this.spawn(
      r,
      mergeSnapshot(r.settings as RunSettings, b.settings),
      'run.rerun',
      req,
    );
  }

  private async spawn(
    parent: { id: string; source_document_id: string },
    settings: RunSettings,
    action: AuditAction,
    req: ActorRequest,
  ) {
    const lic = await this.pool.query(
      'SELECT license_review_status FROM source_documents WHERE id = $1',
      [parent.source_document_id],
    );
    if (lic.rows[0]?.license_review_status === 'rejected')
      throw new ApiError(409, 'STATE_CONFLICT', 'Source licence was rejected');
    const actor = actorName(req.actor);
    return this.inTx(async (c) => {
      const { rows } = await c.query(
        'INSERT INTO extraction_runs (source_document_id, settings, parent_run_id, created_by) VALUES ($1,$2,$3,$4) RETURNING *',
        [parent.source_document_id, JSON.stringify(settings), parent.id, actor],
      );
      await writeAudit(c, actor, action, 'run', rows[0].id, {
        parent_run_id: parent.id,
        settings,
      });
      return rows[0];
    });
  }

  private async inTx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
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

  private async runRow(id: string) {
    uuidParam(id);
    const { rows } = await this.pool.query(
      `SELECT ${runSelect}, r.output_object_key FROM extraction_runs r WHERE r.id = $1`,
      [id],
    );
    if (!rows.length)
      throw new ApiError(404, 'NOT_FOUND', 'Unknown extraction run');
    return rows[0];
  }

  private async reviewStage(r: {
    id: string;
    status: string;
    output_object_key: string | null;
  }): Promise<Stage> {
    const base = {
      stage: 'review',
      started_at: null,
      ended_at: null,
      duration_ms: null,
    };
    if (!['review', 'approved', 'rejected'].includes(r.status))
      return {
        ...base,
        status:
          r.status === 'failed' || r.status === 'cancelled'
            ? 'skipped'
            : 'waiting',
        details: {},
      };
    const total = (await loadDraft(this.storage, r.output_object_key)).length;
    const { rows } = await this.pool.query(
      'SELECT decision, count(*)::int AS n FROM value_decisions WHERE run_id = $1 GROUP BY decision',
      [r.id],
    );
    const n = (d: string) => rows.find((x) => x.decision === d)?.n ?? 0;
    const accepted = n('accept');
    const rejected = n('reject');
    const unknown = n('unknown');
    return {
      ...base,
      status: r.status === 'review' ? 'running' : 'succeeded',
      details: {
        total,
        decided: accepted + rejected + unknown,
        accepted,
        rejected,
        unknown,
      },
    };
  }

  private async publishStage(r: {
    id: string;
    status: string;
  }): Promise<Stage> {
    const base = {
      stage: 'publish',
      started_at: null,
      ended_at: null,
      duration_ms: null,
    };
    const { rows } = await this.pool.query(
      `SELECT rel.id, m.key AS methodology, rel.release, rel.approved_at FROM review_decisions d
       JOIN methodology_releases rel ON rel.id = d.methodology_release_id JOIN methodologies m ON m.id = rel.methodology_id
       WHERE d.extraction_run_id = $1 AND rel.status = 'approved' ORDER BY rel.approved_at DESC LIMIT 1`,
      [r.id],
    );
    if (rows[0])
      return {
        ...base,
        status: 'succeeded',
        ended_at: rows[0].approved_at,
        details: {
          release_id: rows[0].id,
          release: `${rows[0].methodology} ${rows[0].release}`,
        },
      };
    const dead = ['failed', 'cancelled', 'rejected'].includes(r.status);
    return { ...base, status: dead ? 'skipped' : 'waiting', details: {} };
  }
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => [k, sortKeys(x)]),
    );
  return v;
}

function row(
  x?: {
    candidate_id: string;
    kind: string;
    meaning?: string;
    value?: unknown;
    unit?: string;
  },
  y?: typeof x,
) {
  const a = x?.value ?? null;
  const b = y?.value ?? null;
  return {
    candidate_id_a: x?.candidate_id ?? null,
    candidate_id_b: y?.candidate_id ?? null,
    kind: (x ?? y)!.kind,
    meaning: (x ?? y)!.meaning ?? null,
    value_a: a,
    value_b: b,
    unit_a: x?.unit ?? null,
    unit_b: y?.unit ?? null,
    same: !!x && !!y && JSON.stringify(a) === JSON.stringify(b),
  };
}
