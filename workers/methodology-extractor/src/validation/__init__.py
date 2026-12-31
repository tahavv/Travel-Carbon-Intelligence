from __future__ import annotations

from extraction.schema import ExtractionDraft
from validation.conflicts import check_conflicts
from validation.evidence import check_evidence
from validation.ranges import check_ranges
from validation.units import check_units
from validation.unknowns import check_unknowns


def validate(draft: ExtractionDraft) -> ExtractionDraft:
    for c in draft.candidates:
        for check in (check_unknowns, check_evidence, check_units, check_ranges):
            draft.validation_flags += check(c)
    draft.validation_flags += check_conflicts(draft.candidates)
    return draft


def has_blockers(draft: ExtractionDraft) -> bool:
    return any(f.severity == "blocker" for f in draft.validation_flags)
