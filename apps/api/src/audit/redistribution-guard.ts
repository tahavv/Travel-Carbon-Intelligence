export type LicenseStatus = 'pending' | 'approved' | 'restricted' | 'rejected';

const BLOCKED: readonly string[] = ['pending', 'rejected'];

// FR-040: never output source or dataset content whose license review is pending or rejected.
// An unknown status counts as pending. Identity and location stay; the quoted content does not.
export function guardSourceReferences(
  refs: Record<string, unknown>[],
  licenseOf: (sourceId: string) => string | undefined,
): Record<string, unknown>[] {
  return refs.map((r) => {
    const id = typeof r.source_id === 'string' ? r.source_id : '';
    const status = licenseOf(id) ?? 'pending';
    if (!BLOCKED.includes(status)) return r;
    const { excerpt: _e, ...rest } = r;
    return { ...rest, content_withheld: `license_review_status=${status}` };
  });
}
