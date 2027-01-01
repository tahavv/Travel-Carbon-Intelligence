"""Packs the kept blocks into model-sized chunks. Deterministic, no LLM.

Rules: a chunk stays under a token budget (cheap estimate); every kept row travels with its context blocks
(section title, table header) so a row is never separated from its header; a table is kept whole when it fits
and is split at row boundaries only when it alone exceeds the budget, repeating `overlap` rows where it
continues. Block ids stay the GLOBAL indices of the parsed document, so evidence never needs translating."""
from __future__ import annotations

import math
from dataclasses import dataclass

from evidence.normalize import Block

# Input tokens per chunk by model-name prefix (longest prefix wins). A run setting `chunk_token_budget` overrides.
MODEL_TOKEN_BUDGETS: dict[str, int] = {"default": 12_000, "claude": 12_000, "gemini": 12_000, "gpt": 12_000,
                                       "llama": 6_000, "mistral": 6_000}


def budget_for(model: str | None, settings: dict | None = None) -> int:
    if (settings or {}).get("chunk_token_budget"):
        return int(settings["chunk_token_budget"])
    m = (model or "").lower()
    hits = [k for k in MODEL_TOKEN_BUDGETS if k != "default" and m.startswith(k)]
    return MODEL_TOKEN_BUDGETS[max(hits, key=len)] if hits else MODEL_TOKEN_BUDGETS["default"]


def estimate_tokens(text: str) -> int:
    """~3.5 characters per token: pessimistic for English, about right for French and numeric tables."""
    return math.ceil(len(text) / 3.5) + 1


def line(i: int, b: Block) -> str:
    return f"[{i}] {b.text}"


@dataclass
class Chunk:
    indices: list[int]          # global block ids in document order, context blocks included
    rows: int                   # kept (non-context) blocks in it
    tokens: int                 # estimated input tokens, fixed prompt overhead included
    place: str


def _group_key(b: Block) -> tuple:
    return (b.ref.get("sheet") or b.ref.get("page"), b.ctx)


class _Open:
    """The chunk being filled: global ids (context included), kept-row count, estimated tokens."""

    def __init__(self, blocks: list[Block]) -> None:
        self.blocks, self.ids, self.rows, self.tokens = blocks, set(), 0, 0

    def cost(self, i: int) -> tuple[list[int], int]:
        new = [c for c in self.blocks[i].ctx if c not in self.ids] + [i]
        return new, sum(estimate_tokens(line(j, self.blocks[j])) for j in new)

    def add(self, i: int) -> None:
        new, t = self.cost(i)
        self.ids.update(new); self.rows += 1; self.tokens += t


def plan_chunks(blocks: list[Block], kept: list[int], budget: int, overhead: int = 0, overlap: int = 1) -> list[Chunk]:
    """`overhead` = tokens of the fixed prompt + schema sent with every call."""
    room = max(budget - overhead, 1)
    groups: list[list[int]] = []
    for i in kept:
        if groups and _group_key(blocks[groups[-1][-1]]) == _group_key(blocks[i]):
            groups[-1].append(i)
        else:
            groups.append([i])

    chunks: list[Chunk] = []
    cur = _Open(blocks)

    def flush() -> None:
        nonlocal cur
        if cur.ids:
            b0 = blocks[min(cur.ids)]
            chunks.append(Chunk(sorted(cur.ids), cur.rows, cur.tokens + overhead,
                                b0.ref.get("sheet") or f"page {b0.ref.get('page')}"))
        cur = _Open(blocks)

    for g in groups:
        if cur.ids and not _fits(cur, g, room):
            flush()
        if _fits(cur, g, room):
            for i in g:
                cur.add(i)
            continue
        # One table bigger than a whole chunk: split at row boundaries, repeating `overlap` rows at each seam.
        for n, i in enumerate(g):
            if cur.rows and cur.tokens + cur.cost(i)[1] > room:
                tail = g[max(n - overlap, 0):n] if overlap else []
                flush()
                for x in tail:
                    cur.add(x)
            cur.add(i)
    flush()
    return chunks


def _fits(cur: _Open, g: list[int], room: int) -> bool:
    t = _Open(cur.blocks); t.ids, t.rows, t.tokens = set(cur.ids), cur.rows, cur.tokens
    for i in g:
        t.add(i)
    return t.tokens <= room
