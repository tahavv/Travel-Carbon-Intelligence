import { ApiError } from '../common/errors.js';
import type { LoadedRelease, Registry } from './registry-loader.js';

// Only `approved` releases may be calculated. Draft, review, deprecated and withdrawn never are
// (constitution Principle V); history is read from stored results, not by recomputing.
export function selectCalculableRelease(
  registry: Registry,
  methodologyId: string,
  version: string,
): LoadedRelease {
  if (!registry.hasMethodology(methodologyId))
    throw new ApiError(
      400,
      'UNKNOWN_METHODOLOGY',
      `Unknown methodology "${methodologyId}"`,
    );
  const found = registry.get(methodologyId, version);
  if (!found)
    throw new ApiError(
      400,
      'METHODOLOGY_VERSION_NOT_FOUND',
      `No release "${version}" for "${methodologyId}"`,
    );
  if (found.release.status !== 'approved')
    throw new ApiError(
      400,
      'METHODOLOGY_NOT_APPROVED',
      `Release "${version}" of "${methodologyId}" is not approved`,
    );
  return found;
}
