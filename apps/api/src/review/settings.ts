import type pg from 'pg';
import { ApiError } from '../common/errors.js';

export const SETTING_KEYS = [
  'default_model',
  'default_prompt_version',
  'ocr_enabled',
  'max_parallel_runs',
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export type SettingValues = {
  default_model: string | null;
  default_prompt_version: string | null;
  ocr_enabled: boolean;
  max_parallel_runs: number;
};
export interface RunSettings {
  model: string | null;
  prompt_version: string | null;
  ocr_enabled: boolean;
  // Optional per-run extraction limits for the worker (spec 005); absent = worker defaults.
  topic_keywords?: string[];
  max_chunks?: number;
  max_estimated_tokens?: number;
}
export const RUN_EXTRAS = [
  'topic_keywords',
  'max_chunks',
  'max_estimated_tokens',
] as const;
export const MAX_PARALLEL = { min: 1, max: 16 };

const list = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

// Allowed values come from the environment: an admin can pick among them, never invent one.
export const allowedSettings = () => ({
  models: list(process.env.EXTRACTION_MODELS),
  prompt_versions: list(process.env.EXTRACTION_PROMPT_VERSIONS),
  max_parallel_runs: MAX_PARALLEL,
});

export async function readSettings(
  q: Pick<pg.Pool, 'query'>,
): Promise<SettingValues> {
  const a = allowedSettings();
  const v: SettingValues = {
    default_model: a.models[0] ?? null,
    default_prompt_version: a.prompt_versions[0] ?? null,
    ocr_enabled: false,
    max_parallel_runs: 1,
  };
  const { rows } = await q.query('SELECT key, value FROM pipeline_settings');
  for (const r of rows) (v as Record<string, unknown>)[r.key] = r.value;
  return v;
}

const bad = (message: string, details: Record<string, unknown>[]) =>
  new ApiError(400, 'INVALID_INPUT', message, details);

// Checks a partial settings object (keys from SETTING_KEYS) against the allow-lists and ranges.
export function validateSettings(
  partial: Record<string, unknown>,
): Partial<SettingValues> {
  const a = allowedSettings();
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(partial)) {
    if (k === 'default_model') {
      if (typeof val !== 'string' || !a.models.includes(val))
        throw bad(`${k} must be one of the allowed models`, [
          { path: k, allowed: a.models },
        ]);
    } else if (k === 'default_prompt_version') {
      if (typeof val !== 'string' || !a.prompt_versions.includes(val))
        throw bad(`${k} must be one of the allowed prompt versions`, [
          { path: k, allowed: a.prompt_versions },
        ]);
    } else if (k === 'ocr_enabled') {
      if (typeof val !== 'boolean')
        throw bad(`${k} must be a boolean`, [{ path: k }]);
    } else if (k === 'max_parallel_runs') {
      if (!Number.isInteger(val) || (val as number) < 1 || (val as number) > 16)
        throw bad(`${k} must be an integer from 1 to 16`, [
          { path: k, allowed: MAX_PARALLEL },
        ]);
    } else
      throw bad(`Unknown setting ${k}`, [{ path: k, allowed: SETTING_KEYS }]);
    out[k] = val;
  }
  return out as Partial<SettingValues>;
}

const pickExtras = (s: Partial<RunSettings>) =>
  Object.fromEntries(
    RUN_EXTRAS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]),
  );

// The settings a run will use, frozen at creation: defaults overlaid with validated overrides.
export async function runSnapshot(
  q: Pick<pg.Pool, 'query'>,
  overrides: Partial<RunSettings> = {},
): Promise<RunSettings> {
  const d = await readSettings(q);
  const mapped: Record<string, unknown> = {};
  if (overrides.model !== undefined) mapped.default_model = overrides.model;
  if (overrides.prompt_version !== undefined)
    mapped.default_prompt_version = overrides.prompt_version;
  if (overrides.ocr_enabled !== undefined)
    mapped.ocr_enabled = overrides.ocr_enabled;
  const o = validateSettings(mapped);
  return {
    model: o.default_model ?? d.default_model,
    prompt_version: o.default_prompt_version ?? d.default_prompt_version,
    ocr_enabled: o.ocr_enabled ?? d.ocr_enabled,
    ...pickExtras(overrides),
  };
}

// Rerun: the parent's snapshot with validated overrides on top.
export function mergeSnapshot(
  base: RunSettings,
  overrides: Partial<RunSettings> = {},
): RunSettings {
  const mapped: Record<string, unknown> = {};
  if (overrides.model !== undefined) mapped.default_model = overrides.model;
  if (overrides.prompt_version !== undefined)
    mapped.default_prompt_version = overrides.prompt_version;
  if (overrides.ocr_enabled !== undefined)
    mapped.ocr_enabled = overrides.ocr_enabled;
  const o = validateSettings(mapped);
  return {
    model: o.default_model ?? base.model,
    prompt_version: o.default_prompt_version ?? base.prompt_version,
    ocr_enabled: o.ocr_enabled ?? base.ocr_enabled,
    ...pickExtras(base),
    ...pickExtras(overrides),
  };
}
