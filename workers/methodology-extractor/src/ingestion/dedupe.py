from __future__ import annotations

from ingestion.source import SourceFile


def dedupe(sources: list[SourceFile]) -> tuple[list[SourceFile], list[tuple[str, str]]]:
    """Keep the first file per checksum. Returns (kept, [(dropped_source_id, kept_source_id)])."""
    seen: dict[str, SourceFile] = {}
    dropped: list[tuple[str, str]] = []
    for s in sources:
        if s.checksum_sha256 in seen:
            dropped.append((s.source_id, seen[s.checksum_sha256].source_id))
        else:
            seen[s.checksum_sha256] = s
    return list(seen.values()), dropped
