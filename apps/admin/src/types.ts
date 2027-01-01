// Stage details and evidence differ per stage and source, so they stay loosely typed here.
/* eslint-disable @typescript-eslint/no-explicit-any */
export type StageStatus =
  'waiting' | 'running' | 'succeeded' | 'failed' | 'skipped';
export interface Stage {
  stage: string;
  status: StageStatus;
  started_at: string | null;
  ended_at: string | null;
  duration_ms: number | null;
  details: Record<string, any>;
}
export interface RunSettings {
  model: string | null;
  prompt_version: string | null;
  ocr_enabled: boolean;
}
export interface RunDetail {
  id: string;
  source: {
    id: string;
    title: string;
    publisher: string;
    license_review_status: string;
  };
  status: string;
  settings: RunSettings;
  parent_run_id: string | null;
  created_by: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  queued_for_s: number | null;
  error_summary: string | null;
  cancel_requested: boolean;
  stages: Stage[];
}
export interface ValueDecision {
  candidate_id: string;
  decision: 'accept' | 'reject' | 'unknown';
  approver: string;
  approver_type: 'human' | 'ai';
  checks: string[];
  note: string | null;
  version: number;
  decided_at: string;
}
export interface ValueItem {
  candidate_id: string;
  kind: string;
  value: unknown;
  unit: string | null;
  meaning: string | null;
  conditions: Record<string, unknown> | null;
  evidence: Record<string, any>[];
  flags: { code: string; severity: string; message?: string }[];
  decision: ValueDecision | null;
}
export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}
