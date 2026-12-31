"""Docling PDF parsing (layout-aware). Optional: `pip install .[docling]` (pulls torch)."""
from __future__ import annotations

from pathlib import Path

from evidence.normalize import Block


def parse_pdf_docling(path: Path) -> list[Block]:
    try:
        from docling.document_converter import DocumentConverter
    except ImportError as e:  # pragma: no cover - depends on the optional extra
        raise RuntimeError("Docling is not installed: pip install .[docling]") from e
    doc = DocumentConverter().convert(str(path)).document
    blocks: list[Block] = []
    for item, _level in doc.iterate_items():
        text = getattr(item, "text", None)
        prov = getattr(item, "prov", None)
        if text and prov:
            blocks.append(Block("text", text, {"page": prov[0].page_no}))
    return blocks
