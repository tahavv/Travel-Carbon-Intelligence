import releaseSchema from '../../../registry/schema/registry-release.schema.json' with { type: 'json' };
import manifestSchema from '../../../sources/manifests/manifest.schema.json' with { type: 'json' };
import type { Ajv } from 'ajv';
import Ajv2020Module from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';

// ajv ships CommonJS; unwrap the default export under NodeNext ESM.
const unwrap = <T>(m: unknown): T =>
  ((m as { default?: unknown }).default ?? m) as T;
const Ajv2020 = unwrap<new (opts: object) => Ajv>(Ajv2020Module);
const addFormats = unwrap<(a: Ajv) => void>(addFormatsModule);

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

const releaseValidator = ajv.compile(releaseSchema);
const manifestValidator = ajv.compile(manifestSchema);

export type ReleaseStatus =
  'draft' | 'review' | 'approved' | 'deprecated' | 'withdrawn';

export interface Evidence {
  source_id: string;
  page?: number;
  table?: string;
  sheet?: string;
  row?: number | string;
  section?: string;
  url?: string;
  excerpt?: string;
}

export interface Factor {
  id: string;
  value: number;
  unit: string;
  meaning: string;
  conditions?: Record<string, unknown>;
  geographic_scope?: string | null;
  temporal_scope?: string | null;
  evidence: Evidence[];
}

export interface Rule {
  id: string;
  kind: string;
  parameters: Record<string, unknown>;
  conditions?: Record<string, unknown>;
  evidence: Evidence[];
}

export interface RegistryRelease {
  schema_version: string;
  activity_type: string;
  methodology_id: string;
  name?: string;
  release: string;
  status: ReleaseStatus;
  publisher: string;
  publication_date?: string | null;
  effective_from?: string | null;
  effective_to?: string | null;
  license: {
    identifier: string | null;
    url?: string | null;
    redistribution_allowed: boolean | null;
    review_status: string;
  };
  implementation: { key: string; version: string };
  inputs: { required: string[]; optional: string[] };
  boundaries: {
    gas_basis: 'CO2' | 'CO2e' | 'unknown';
    lifecycle_scope: 'TTW' | 'WTW' | 'other' | 'unknown';
    non_co2_included: boolean | 'unknown';
  };
  factors: Factor[];
  rules: Rule[];
  sources: unknown[];
  limitations: string[];
}

const fmt = (
  errors: { instancePath: string; message?: string }[] | null | undefined,
): string[] =>
  (errors ?? []).map(
    (e) => `${e.instancePath || '/'} ${e.message ?? 'invalid'}`,
  );

export function validateRelease(data: unknown): string[] {
  return releaseValidator(data) ? [] : fmt(releaseValidator.errors);
}

export function validateManifest(data: unknown): string[] {
  return manifestValidator(data) ? [] : fmt(manifestValidator.errors);
}

// Placeholder tokens are allowed in drafts and illustrations, never in a published release.
export function findPlaceholders(data: unknown, path = ''): string[] {
  if (typeof data === 'string')
    return /TO_BE_(CONFIRMED|VERIFIED)|TODO|TBD/.test(data)
      ? [`${path || '/'}: "${data}"`]
      : [];
  if (Array.isArray(data))
    return data.flatMap((v, i) => findPlaceholders(v, `${path}/${i}`));
  if (data && typeof data === 'object')
    return Object.entries(data).flatMap(([k, v]) =>
      findPlaceholders(v, `${path}/${k}`),
    );
  return [];
}
