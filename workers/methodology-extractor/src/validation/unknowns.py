from __future__ import annotations

from extraction.schema import Candidate, ValidationFlag

# A guessed default is worse than an unknown. These strings stand in for "I made something up".
GUESS_TOKENS = {"unknown", "n/a", "na", "none", "tbd", "todo", "default", "assumed", "estimated", "approx", "?"}


def check_unknowns(c: Candidate) -> list[ValidationFlag]:
    flags = []
    if isinstance(c.value, str) and c.value.strip().lower() in GUESS_TOKENS:
        flags.append(ValidationFlag(candidate_id=c.candidate_id, code="SCHEMA_ERROR", severity="blocker",
                                    message=f'Placeholder value "{c.value}": use null and list it in unknown_fields'))
    if c.value is None and "value" not in c.unknown_fields and c.kind == "factor":
        flags.append(ValidationFlag(candidate_id=c.candidate_id, code="SCHEMA_ERROR", severity="blocker",
                                    message="Factor without a value must list 'value' in unknown_fields"))
    if c.inferred:
        flags.append(ValidationFlag(candidate_id=c.candidate_id, code="INFERRED_INTERPRETATION", severity="warning",
                                    message="Interpretation, not printed content: reviewer must confirm"))
    return flags
