import { ApiError } from '../common/errors.js';
import type { LoadedRelease, Registry } from './registry-loader.js';
import { selectCalculableRelease } from './release-guard.js';

// Pinned version: exactly that release, which must be approved. No pin: the newest approved release
// whose effective window contains the travel date (open bounds when unset; today when no date given).
export function resolveRelease(
  registry: Registry,
  id: string,
  version?: string,
  travelDate?: string,
  today = new Date().toISOString().slice(0, 10),
): LoadedRelease {
  if (version) return selectCalculableRelease(registry, id, version);
  if (!registry.hasMethodology(id))
    throw new ApiError(
      400,
      'UNKNOWN_METHODOLOGY',
      `Unknown methodology "${id}"`,
    );
  const date = travelDate ?? today;
  const approved = registry
    .releases(id)
    .filter((r) => r.release.status === 'approved');
  if (!approved.length)
    throw new ApiError(
      400,
      'METHODOLOGY_NOT_APPROVED',
      `No approved release for "${id}"`,
    );
  const effective = approved
    .filter(
      (r) =>
        (!r.release.effective_from || r.release.effective_from <= date) &&
        (!r.release.effective_to || date <= r.release.effective_to),
    )
    .sort(
      (a, b) =>
        (b.release.publication_date ?? '').localeCompare(
          a.release.publication_date ?? '',
        ) || String(b.release.release).localeCompare(String(a.release.release)),
    );
  if (!effective.length)
    throw new ApiError(
      400,
      'METHODOLOGY_VERSION_NOT_FOUND',
      `No approved release of "${id}" is effective on ${date}`,
    );
  return effective[0];
}
