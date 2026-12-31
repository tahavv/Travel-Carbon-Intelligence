"""Targeted PDF text/table extraction with pdfplumber. Page numbers are 1-based."""
from __future__ import annotations

import io
from dataclasses import dataclass
from pathlib import Path

import pdfplumber


@dataclass(frozen=True)
class PageContent:
    number: int
    text: str
    tables: list[list[list[str | None]]]
    char_count: int
    image_count: int


def read_pages(path: Path) -> list[PageContent]:
    out: list[PageContent] = []
    with pdfplumber.open(path) as pdf:
        for i, p in enumerate(pdf.pages, 1):
            out.append(PageContent(i, p.extract_text() or "", p.extract_tables(), len(p.chars), len(p.images)))
    return out


def render_png(path: Path, page_number: int, resolution: int = 200) -> bytes:
    with pdfplumber.open(path) as pdf:
        buf = io.BytesIO()
        pdf.pages[page_number - 1].to_image(resolution=resolution).original.save(buf, format="PNG")
        return buf.getvalue()
