from __future__ import annotations

import re

from extraction.schema import Candidate, ValidationFlag

# Factors must be dimensionally "mass of gas per activity unit", e.g. kgCO2e/passenger.km, kg CO2e per km.
_UNIT = re.compile(r"^\s*(g|kg|t)\s*(CO2e?|CH4|N2O)?\s*(e)?\s*(/|per)\s*\S+", re.IGNORECASE)


def check_units(c: Candidate) -> list[ValidationFlag]:
    if c.kind != "factor" or c.value is None:
        return []
    if not c.unit:
        return [ValidationFlag(candidate_id=c.candidate_id, code="MISSING_UNIT", severity="blocker",
                               message="Factor has a value but no unit")]
    if not _UNIT.match(c.unit):
        return [ValidationFlag(candidate_id=c.candidate_id, code="MISSING_UNIT", severity="blocker",
                               message=f'Unit "{c.unit}" is not mass-of-gas per activity unit')]
    return []
