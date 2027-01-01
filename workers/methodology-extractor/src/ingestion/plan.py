"""Extraction plan for one document: pre-filter -> chunks -> cost estimate -> cost guard. No LLM, no key."""
from __future__ import annotations

import json
import os
from dataclasses import dataclass

from evidence.normalize import Block
from extraction.extract import MODEL_SCHEMA, load_prompt
from ingestion.chunker import Chunk, budget_for, estimate_tokens, plan_chunks
from ingestion.relevance import Selection, Topic, select_blocks

DEFAULT_MAX_CHUNKS = 40
DEFAULT_MAX_TOKENS = 600_000


class CostGuardError(RuntimeError):
    """The plan is bigger than the run limits; nothing was sent to a model."""


def _limit(settings: dict, key: str, env: str, default: int) -> int:
    return int(settings.get(key) or os.environ.get(env) or default)


@dataclass
class Plan:
    blocks: list[Block]
    selection: Selection
    chunks: list[Chunk]
    budget: int
    calls_per_chunk: int          # 2 when a cross-check model re-reads every chunk
    topic: Topic
    max_chunks: int
    max_tokens: int

    @property
    def estimated_tokens(self) -> int:
        return sum(c.tokens for c in self.chunks) * self.calls_per_chunk

    def details(self) -> dict:
        return {"prefilter": {**self.selection.stats, "topic": self.topic.name},
                "chunks": len(self.chunks), "chunk_token_budget": self.budget,
                "estimated_tokens": self.estimated_tokens, "estimated_calls": len(self.chunks) * self.calls_per_chunk,
                "limits": {"max_chunks": self.max_chunks, "max_estimated_tokens": self.max_tokens}}

    def guard(self) -> None:
        n, t = len(self.chunks), self.estimated_tokens
        if n == 0:
            raise CostGuardError(f"No block of {len(self.blocks)} matched the topic '{self.topic.name}': nothing to "
                                 "extract. Check the topic keywords (run setting topic_keywords).")
        if n > self.max_chunks or t > self.max_tokens:
            raise CostGuardError(
                f"Cost guard: {n} chunks, ~{t:,} estimated input tokens ({len(self.selection.kept)} of "
                f"{len(self.blocks)} blocks kept) exceed the limits of {self.max_chunks} chunks / {self.max_tokens:,} "
                "tokens. Narrow the topic keywords, or raise max_chunks / max_estimated_tokens for this run.")


def build_plan(blocks: list[Block], settings: dict | None = None, model: str | None = None,
               cross_check: bool = False) -> Plan:
    settings = settings or {}
    topic = Topic.from_settings(settings)
    sel = select_blocks(blocks, topic)
    budget = budget_for(model, settings)
    try:
        prompt = load_prompt(settings.get("prompt_version"))[1]
    except ValueError:  # unknown prompt version: the extract stage reports it; the estimate uses the default
        prompt = load_prompt(None)[1]
    overhead = estimate_tokens(prompt + json.dumps(MODEL_SCHEMA))
    return Plan(blocks, sel, plan_chunks(blocks, sel.kept, budget, overhead), budget, 2 if cross_check else 1, topic,
                _limit(settings, "max_chunks", "EXTRACT_MAX_CHUNKS", DEFAULT_MAX_CHUNKS),
                _limit(settings, "max_estimated_tokens", "EXTRACT_MAX_TOKENS", DEFAULT_MAX_TOKENS))
