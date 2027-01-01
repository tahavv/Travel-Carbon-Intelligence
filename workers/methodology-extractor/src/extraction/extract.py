"""LLM extraction with grounding: evidence coordinates come from OUR parsed blocks, never from the model."""
from __future__ import annotations

import re
import uuid
from pathlib import Path
from typing import Any

from evidence.normalize import Block
from extraction.llm_client import LlmClient
from extraction.schema import Candidate, DraftSource, ExtractionDraft, Run, ValidationFlag
from ingestion.source import SourceFile

PARSER_VERSION = "0.1.0"
PROMPT_VERSION = "v2"
PROMPT_DIR = Path(__file__).parent / "prompts"
PROMPT = (PROMPT_DIR / f"{PROMPT_VERSION}.md").read_text(encoding="utf-8")


def available_prompt_versions() -> list[str]:
    return sorted(p.stem for p in PROMPT_DIR.glob("*.md"))


def load_prompt(version: str | None) -> tuple[str, str]:
    """(version, text). None means the current default. Unknown versions are refused, never guessed."""
    if not version or version == PROMPT_VERSION:
        return PROMPT_VERSION, PROMPT
    if version not in available_prompt_versions():
        raise ValueError(f"Unknown prompt version {version!r}; available: {available_prompt_versions()}")
    return version, (PROMPT_DIR / f"{version}.md").read_text(encoding="utf-8")

# What the model must return. Evidence is block ids only.
MODEL_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["candidates"],
    "properties": {
        "candidates": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["kind", "inferred", "evidence_block_ids"],
                "properties": {
                    "kind": {"enum": ["factor", "rule", "input_requirement", "boundary", "limitation"]},
                    "value": {"type": ["number", "string", "boolean", "null"]},
                    "unit": {"type": ["string", "null"]},
                    "meaning": {"type": ["string", "null"]},
                    "conditions": {"type": ["object", "null"]},
                    "geographic_scope": {"type": ["string", "null"]},
                    "temporal_scope": {"type": ["string", "null"]},
                    "unknown_fields": {"type": "array", "items": {"type": "string"}},
                    "inferred": {"type": "boolean"},
                    "extraction_confidence": {"type": ["number", "null"]},
                    "evidence_block_ids": {"type": "array", "minItems": 1, "items": {"type": "integer"}},
                },
            },
        }
    },
}


def render_blocks(blocks: list[Block], indices: list[int] | None = None) -> str:
    """Numbered lines. With `indices` only those blocks, still numbered by their global position."""
    return "\n".join(f"[{i}] {blocks[i].text}" for i in (range(len(blocks)) if indices is None else indices))


def _number_in(value: float, text: str) -> bool:
    """True if the number appears in the text as printed (comma decimals and thousands separators allowed)."""
    wanted = float(value)
    for tok in re.findall(r"-?\d[\d.,]*(?:[eE][-+]?\d+)?", text):
        for cand in (tok.replace(",", "."), tok.replace(",", "")):
            try:
                if float(cand) == wanted:
                    return True
            except ValueError:
                pass
    return False


def extract(
    blocks: list[Block], source: SourceFile, client: LlmClient, run_id: str | None = None,
    prompt_version: str | None = None, indices: list[int] | None = None,
) -> ExtractionDraft:
    """`indices`: the chunk of blocks shown to the model (global ids). A cited id outside the chunk is refused."""
    version, prompt = load_prompt(prompt_version)
    shown = set(range(len(blocks)) if indices is None else indices)
    out = client.complete_json(prompt, render_blocks(blocks, indices), MODEL_SCHEMA)
    candidates: list[Candidate] = []
    flags: list[ValidationFlag] = []
    for n, raw in enumerate(out.get("candidates", []), 1):
        cid = f"c{n}"
        ids = raw.get("evidence_block_ids") or []
        bad = [i for i in ids if not isinstance(i, int) or i not in shown]
        if not ids or bad:
            flags.append(ValidationFlag(candidate_id=cid, code="MISSING_EVIDENCE", severity="blocker",
                                        message=f"Unknown or missing evidence block ids: {ids}"))
            continue
        cited = [blocks[i] for i in ids]
        try:
            cand = Candidate(
                candidate_id=cid,
                **{k: raw[k] for k in ("kind", "value", "unit", "meaning", "conditions", "geographic_scope",
                                       "temporal_scope", "unknown_fields", "inferred", "extraction_confidence") if k in raw},
                evidence=[b.evidence(source.source_id) for b in cited],
            )
        except Exception as e:  # schema violation from the model
            flags.append(ValidationFlag(candidate_id=cid, code="SCHEMA_ERROR", severity="blocker", message=str(e)[:300]))
            continue
        if isinstance(cand.value, (int, float)) and not isinstance(cand.value, bool):
            if not any(_number_in(cand.value, b.text) for b in cited):
                flags.append(ValidationFlag(candidate_id=cid, code="MISSING_EVIDENCE", severity="blocker",
                                            message=f"Value {cand.value} does not appear in the cited blocks"))
        candidates.append(cand)
    return ExtractionDraft(
        run=Run(run_id=run_id or str(uuid.uuid4()), parser_version=PARSER_VERSION, prompt_version=version,
                model_provider=client.provider, model_name=client.model),
        source=DraftSource(source_id=source.source_id, document_checksum=source.checksum),
        candidates=candidates,
        validation_flags=flags,
    )
