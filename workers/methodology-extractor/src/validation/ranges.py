from __future__ import annotations

from extraction.schema import Candidate, ValidationFlag

# Plausibility bands for per-activity factors. They only raise warnings; values are never changed.
BANDS_KG_PER_UNIT = {"passenger.km": (0.005, 1.5), "pkm": (0.005, 1.5), "t.km": (0.01, 5.0), "km": (0.01, 5.0)}


def check_ranges(c: Candidate) -> list[ValidationFlag]:
    if c.kind != "factor" or not isinstance(c.value, (int, float)) or not c.unit:
        return []
    u = c.unit.lower().replace(" ", "")
    if not u.startswith("kg") or "/" not in u:
        return []
    band = BANDS_KG_PER_UNIT.get(u.split("/", 1)[1])
    if band and not band[0] <= c.value <= band[1]:
        return [ValidationFlag(candidate_id=c.candidate_id, code="OUT_OF_RANGE", severity="warning",
                               message=f"{c.value} {c.unit} outside plausible {band[0]}-{band[1]}")]
    return []
