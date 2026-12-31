from __future__ import annotations

from extraction.extract import MODEL_SCHEMA, PROMPT, render_blocks
from extraction.llm_client import LlmClient
from extraction.schema import CrossCheck, ExtractionDraft, ValidationFlag
from evidence.normalize import Block


def cross_check(draft: ExtractionDraft, blocks: list[Block], second: LlmClient) -> ExtractionDraft:
    """A second model re-reads the same blocks. Disagreement becomes a review flag; it never edits a value
    and never overrides the first model (the second model is a discrepancy detector, not an authority)."""
    out = second.complete_json(PROMPT, render_blocks(blocks), MODEL_SCHEMA).get("candidates", [])
    other = {tuple(sorted(r.get("evidence_block_ids", []))): r for r in out}
    draft.run.cross_check_model = second.model
    for c in draft.candidates:
        ids = tuple(sorted({i for e in c.evidence for i, b in enumerate(blocks) if b.text[:300] == e.excerpt}))
        alt = other.get(ids)
        agrees = alt is not None and alt.get("value") == c.value
        c.cross_check = CrossCheck(agrees=agrees, alternative_value=None if alt is None else alt.get("value"))
        if not agrees:
            draft.validation_flags.append(ValidationFlag(
                candidate_id=c.candidate_id, code="CROSS_CHECK_DISAGREEMENT", severity="warning",
                message=f"Second model value: {None if alt is None else alt.get('value')}"))
    return draft
