from __future__ import annotations

import json

from extraction.schema import Candidate, ValidationFlag


def check_conflicts(cs: list[Candidate]) -> list[ValidationFlag]:
    """Same kind + conditions + unit with a different value is a conflict; an identical repeat is a duplicate."""
    seen: dict[str, Candidate] = {}
    flags = []
    for c in cs:
        if c.kind != "factor":
            continue
        key = json.dumps([c.kind, c.unit, c.conditions, c.geographic_scope, c.temporal_scope], sort_keys=True, default=str)
        if key in seen:
            same = seen[key].value == c.value
            flags.append(ValidationFlag(
                candidate_id=c.candidate_id, code="DUPLICATE_OR_CONFLICT", severity="warning" if same else "blocker",
                message=f"{'Duplicate' if same else 'Conflicts'} with {seen[key].candidate_id}"))
        else:
            seen[key] = c
    return flags
