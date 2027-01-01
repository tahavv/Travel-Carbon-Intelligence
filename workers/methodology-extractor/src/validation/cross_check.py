from __future__ import annotations

from extraction.extract import MODEL_SCHEMA, PROMPT, _number_in, render_blocks
from extraction.llm_client import LlmClient
from extraction.schema import CrossCheck, ExtractionDraft, ValidationFlag
from evidence.normalize import Block


def cross_check(draft: ExtractionDraft, blocks: list[Block], second: LlmClient,
                indices: list[int] | None = None) -> ExtractionDraft:
    """A second model re-reads the same blocks. Disagreement becomes a review flag; it never edits a value
    and never overrides the first model (the second model is a discrepancy detector, not an authority)."""
    out = second.complete_json(PROMPT, render_blocks(blocks, indices), MODEL_SCHEMA).get("candidates", [])
    draft.run.cross_check_model = second.model
    for c in draft.candidates:
        # The blocks that print this value; the second model "covers" the candidate if it cites any of them.
        scope = range(len(blocks)) if indices is None else indices
        where = {i for i in scope if isinstance(c.value, (int, float)) and _number_in(c.value, blocks[i].text)}
        where = where or {i for i in scope if any(blocks[i].text[:300] == e.excerpt for e in c.evidence)}
        alts = [r for r in out if where & set(r.get("evidence_block_ids", []))]
        agrees = any(r.get("value") == c.value for r in alts)
        alt = None if agrees or not alts else alts[0].get("value")
        c.cross_check = CrossCheck(agrees=agrees, alternative_value=alt)
        if not agrees:
            draft.validation_flags.append(ValidationFlag(
                candidate_id=c.candidate_id, code="CROSS_CHECK_DISAGREEMENT", severity="warning",
                message=f"Second model value: {alt}"))
    return draft
