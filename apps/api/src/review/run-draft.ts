import type pg from 'pg';
import { ApiError } from '../common/errors.js';
import type { ObjectStorage } from './object-storage.js';

export interface DraftCandidate {
  candidate_id: string;
  kind: string;
  value?: unknown;
  unit?: string;
  meaning?: string;
  conditions?: Record<string, unknown>;
  evidence?: unknown[];
  [k: string]: unknown;
}

// The draft the worker stored for a run (output_object_key). 409 when the run has none yet.
export async function loadDraft(
  storage: ObjectStorage,
  key: string | null,
): Promise<DraftCandidate[]> {
  if (!key) throw new ApiError(409, 'STATE_CONFLICT', 'Run has no draft');
  const doc = JSON.parse((await storage.get(key)).toString('utf8'));
  return (doc.draft?.candidates ?? []) as DraftCandidate[];
}

// Candidate ids of a run's draft that have no decision yet. Empty for a run without a draft.
export async function undecidedCandidates(
  pool: Pick<pg.Pool, 'query'>,
  storage: ObjectStorage,
  runId: string,
): Promise<string[]> {
  const { rows } = await pool.query(
    'SELECT output_object_key FROM extraction_runs WHERE id = $1',
    [runId],
  );
  if (!rows[0]?.output_object_key) return [];
  const cands = await loadDraft(storage, rows[0].output_object_key);
  const done = await pool.query(
    'SELECT candidate_id FROM value_decisions WHERE run_id = $1',
    [runId],
  );
  const decided = new Set(done.rows.map((r) => r.candidate_id));
  return cands.map((c) => c.candidate_id).filter((id) => !decided.has(id));
}
