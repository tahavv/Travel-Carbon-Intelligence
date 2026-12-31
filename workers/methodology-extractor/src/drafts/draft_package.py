"""Turns a validated extraction draft into a registry DRAFT package plus a review report.
Never an approved release: status is always "draft" and nothing here can publish."""
from __future__ import annotations

import re
from typing import Any

from extraction.schema import ExtractionDraft
from ingestion.source import SourceFile


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def build_package(draft: ExtractionDraft, source: SourceFile, methodology_id: str, release: str,
                  activity_type: str = "flight") -> dict[str, Any]:
    factors, rules = [], []
    for c in draft.candidates:
        ev = [e.model_dump(exclude_none=True, exclude={"table_coordinates"}) for e in c.evidence]
        if c.kind == "factor" and isinstance(c.value, (int, float)) and c.unit:
            factors.append({"id": f"{methodology_id}-{release}-{c.candidate_id}", "value": c.value, "unit": c.unit,
                            "meaning": c.meaning or "unknown", "conditions": c.conditions or {},
                            "geographic_scope": c.geographic_scope, "temporal_scope": c.temporal_scope, "evidence": ev})
        elif c.kind == "rule":
            rules.append({"id": f"rule-{c.candidate_id}", "kind": "extracted", "parameters": {"value": c.value, "meaning": c.meaning},
                          "conditions": c.conditions or {}, "evidence": ev})
    return {
        "schema_version": "1.0", "activity_type": activity_type, "methodology_id": methodology_id,
        "release": release, "status": "draft", "publisher": source.publisher,
        "license": {"identifier": None, "url": None, "redistribution_allowed": None,
                    "review_status": source.license_review_status},
        "implementation": {"key": f"{activity_type}.{methodology_id}", "version": "0.0.0"},
        "inputs": {"required": [], "optional": []},
        "boundaries": {"gas_basis": "unknown", "lifecycle_scope": "unknown", "non_co2_included": "unknown"},
        "factors": factors, "rules": rules,
        "sources": [{"source_id": source.source_id, "document_checksum": source.checksum}],
        "limitations": ["Machine-extracted draft: boundaries, inputs and implementation are unreviewed."],
    }


def review_report(draft: ExtractionDraft) -> str:
    """Markdown for the reviewer: what was proposed, from where, and every flag. Diff only."""
    blockers = [f for f in draft.validation_flags if f.severity == "blocker"]
    lines = [f"# Extraction review: {draft.source.source_id}", "",
             f"Run `{draft.run.run_id}`, model `{draft.run.model_provider}/{draft.run.model_name}`, prompt `{draft.run.prompt_version}`.",
             f"Candidates: {len(draft.candidates)}. Blockers: {len(blockers)}. Warnings: {len(draft.validation_flags) - len(blockers)}.",
             "", "**This is a draft. It cannot be calculated or published from here.**", ""]
    flags: dict[str | None, list[str]] = {}
    for f in draft.validation_flags:
        flags.setdefault(f.candidate_id, []).append(f"{f.severity.upper()} {f.code}: {f.message or ''}")
    for c in draft.candidates:
        e = c.evidence[0]
        loc = ", ".join(f"{k} {v}" for k, v in (("page", e.page), ("sheet", e.sheet), ("row", e.row), ("table", e.table)) if v)
        lines += [f"## {c.candidate_id} ({c.kind}){' [INFERRED]' if c.inferred else ''}",
                  f"- value: `{c.value}` {c.unit or ''}", f"- conditions: `{c.conditions}`", f"- source: {loc}",
                  f"- excerpt: > {e.excerpt}"]
        lines += [f"- {m}" for m in flags.get(c.candidate_id, [])]
        lines.append("")
    lines += [f"- UNATTACHED {m}" for m in flags.get(None, [])]
    return "\n".join(lines)
