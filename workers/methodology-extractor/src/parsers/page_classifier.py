from __future__ import annotations

from typing import Literal

from parsers.pdf_plumber import PageContent

PageKind = Literal["text", "scanned", "empty"]


def classify(page: PageContent) -> PageKind:
    """Only pages with images and no extractable characters are routed to OCR."""
    if page.char_count > 0:
        return "text"
    return "scanned" if page.image_count > 0 else "empty"
