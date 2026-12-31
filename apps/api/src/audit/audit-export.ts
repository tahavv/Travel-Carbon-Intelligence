import type { StoredRecord } from '../calculations/calculation-record.repository.js';
import type { Registry } from '../methodologies/registry-loader.js';
import { guardSourceReferences } from './redistribution-guard.js';

export const AUDIT_EXPORT_FORMAT = 'travel-emissions.audit-export/1';

// Structured, self-contained export of what was stored for one request: inputs, versions,
// results and the audit trace, with source content filtered by the redistribution guard.
export function buildAuditExport(
  requestId: string,
  rows: StoredRecord[],
  registry: Registry,
) {
  return {
    format: AUDIT_EXPORT_FORMAT,
    calculation_id: requestId,
    items: rows.map((row) => {
      const r = row.result_snapshot;
      const rel = r.methodology?.version
        ? registry.get(r.methodology.id, r.methodology.version)
        : undefined;
      // Sources of a release inherit that release's license review.
      const license = rel?.release.license.review_status;
      const audit = r.audit && {
        ...r.audit,
        source_references: guardSourceReferences(
          r.audit.source_references,
          () => license,
        ),
      };
      return {
        record_id: row.id,
        item_id: row.item_id,
        recorded_at: row.created_at,
        status: row.status,
        methodology_release_id: row.methodology_release_id,
        reference_release_ids: row.reference_release_ids,
        input: row.input_snapshot,
        result: { ...r, ...(audit ? { audit } : {}) },
      };
    }),
  };
}
