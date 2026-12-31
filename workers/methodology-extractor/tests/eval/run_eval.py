"""Scores an extraction client against the manually verified gold set.
Live use: python tests/eval/run_eval.py anthropic:<model>   (needs ANTHROPIC_API_KEY)"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from evidence.normalize import Block
from extraction.extract import extract
from ingestion.source import SourceFile
from validation import validate

GOLD = Path(__file__).parents[1] / "gold"


def evaluate(client, gold_path: Path, source: SourceFile) -> dict:
    gold = json.loads(gold_path.read_text(encoding="utf-8"))
    blocks = [Block("table_row", b["text"], b["ref"]) for b in gold["blocks"]]
    draft = validate(extract(blocks, source, client))
    got = [c for c in draft.candidates if c.kind == "factor"]
    exp = gold["expected"]
    hit = [e for e in exp if any(c.value == e["value"] for c in got)]
    unit_ok = [e for e in hit if any(c.value == e["value"] and c.unit == e["unit"] for c in got)]
    cite_ok = [e for e in hit if any(c.value == e["value"] and blocks[e["block"]].text[:300] == c.evidence[0].excerpt for c in got)]
    invented = [c for c in got if not any(c.value == e["value"] for e in exp)]
    return {
        "numeric_recall": len(hit) / len(exp), "unit_accuracy": len(unit_ok) / len(exp),
        "citation_accuracy": len(cite_ok) / len(exp), "invented_values": len(invented),
        "blockers": sum(f.severity == "blocker" for f in draft.validation_flags),
    }


if __name__ == "__main__":  # pragma: no cover - needs a live model
    from extraction.llm_client import AnthropicClient

    provider, _, model = (sys.argv[1] if len(sys.argv) > 1 else "").partition(":")
    if provider != "anthropic" or not model:
        sys.exit("usage: run_eval.py anthropic:<model>")
    src = SourceFile(source_id="defra-2026-full-set", publisher="DESNZ", title="gold", path=Path("."),
                     media_type="xlsx", checksum_sha256="0" * 64)
    print(json.dumps(evaluate(AnthropicClient(model), GOLD / "defra-air.json", src), indent=2))
