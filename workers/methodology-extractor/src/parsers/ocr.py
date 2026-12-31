from __future__ import annotations

import io
from typing import Protocol


class OcrBackend(Protocol):
    def recognize(self, png: bytes) -> str: ...


class TesseractBackend:
    """Initial backend. Needs `pip install .[ocr]` and the tesseract binary on PATH."""

    def __init__(self, lang: str = "eng") -> None:
        self.lang = lang

    def recognize(self, png: bytes) -> str:
        import pytesseract  # lazy: optional dependency
        from PIL import Image

        return pytesseract.image_to_string(Image.open(io.BytesIO(png)), lang=self.lang)
