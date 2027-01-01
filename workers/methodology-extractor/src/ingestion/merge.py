"""Per-chunk extraction results: stored form and merge. Identical candidates collapse; differing ones stay
visible (the existing conflict check flags them on the merged list). No value is ever picked or edited here."""
from __future__ import annotations

import json
import re
from typing import Any

from extraction.schema import Candidate, DraftSource, ExtractionDraft, Run, ValidationFlag


def chunk_result(draft: ExtractionDraft, usage: dict | None = None) -> dict[str, Any]:
    """JSON-safe result of one chunk, with chunk-local candidate ids (c1..cN, N = raw model candidates)."""
    ids = [int(m.group(1)) for x in [*draft.candidates, *draft.validation_flags]
           if (cid := getattr(x, "candidate_id", None)) and (m := re.fullmatch(r"c(\d+)", cid))]
    return {"candidates": [c.model_dump(mode="json", exclude_none=True) for c in draft.candidates],
            "flags": [f.model_dump(mode="json", exclude_none=True) for f in draft.validation_flags],
            "raw": max(ids, default=0), "usage": usage}


def _key(c: Candidate) -> str:
    ev = sorted((e.sheet, e.page, e.table, str(e.row)) for e in c.evidence)
    return json.dumps([c.kind, c.value, c.unit, c.meaning, c.conditions, c.geographic_scope, c.temporal_scope, ev],
                      sort_keys=True, default=str)


def merge_results(results: list[dict[str, Any]], run: Run, source: DraftSource) -> ExtractionDraft:
    cands: list[Candidate] = []
    flags: list[ValidationFlag] = []
    seen: dict[str, str] = {}
    flag_keys: set[tuple] = set()
    offset = 0
    for res in results:
        idmap: dict[str, str] = {}
        for raw in res["candidates"]:
            c = Candidate.model_validate(raw)
            new = f"c{offset + int(c.candidate_id[1:])}"
            idmap[c.candidate_id] = seen.get(_key(c), new)
            if _key(c) in seen:
                continue  # identical candidate from an overlapping chunk
            seen[_key(c)] = new
            c.candidate_id = new
            cands.append(c)
        for raw in res["flags"]:
            f = ValidationFlag.model_validate(raw)
            if f.candidate_id:
                f.candidate_id = idmap.get(f.candidate_id, f"c{offset + int(f.candidate_id[1:])}")
            if (f.candidate_id, f.code, f.message) not in flag_keys:
                flag_keys.add((f.candidate_id, f.code, f.message))
                flags.append(f)
        offset += res["raw"]
    return ExtractionDraft(run=run, source=source, candidates=cands, validation_flags=flags)
