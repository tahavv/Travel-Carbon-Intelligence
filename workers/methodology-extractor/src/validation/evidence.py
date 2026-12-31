from __future__ import annotations

from extraction.schema import Candidate, ValidationFlag


def check_evidence(c: Candidate) -> list[ValidationFlag]:
    """Every evidence item needs a locator (page, sheet, table or section) and an excerpt."""
    flags = []
    for e in c.evidence:
        if not (e.page or e.sheet or e.table or e.section) or not e.excerpt:
            flags.append(ValidationFlag(candidate_id=c.candidate_id, code="MISSING_EVIDENCE", severity="blocker",
                                        message="Evidence lacks a locator or an excerpt"))
            break
    return flags
