"""Intermediate representation: every piece of parsed content keeps its source coordinates."""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from extraction.schema import Evidence
from parsers import pdf_plumber, spreadsheet
from parsers.ocr import OcrBackend
from parsers.page_classifier import classify


@dataclass(frozen=True)
class Block:
    kind: str  # "text" | "table_row" | "cell"
    text: str
    ref: dict[str, Any] = field(default_factory=dict)  # page | sheet,row,column | table
    ocr: bool = False

    def evidence(self, source_id: str, max_excerpt: int = 300) -> Evidence:
        r = self.ref
        return Evidence(
            source_id=source_id,
            page=r.get("page"),
            sheet=r.get("sheet"),
            row=r.get("row"),
            table=r.get("table"),
            excerpt=self.text[:max_excerpt],
            table_coordinates={"column": r["column"]} if "column" in r else None,
        )


def normalize_pdf(path: Path, ocr: OcrBackend | None = None) -> tuple[list[Block], list[int]]:
    """Returns (blocks, pages that needed OCR but had no backend)."""
    blocks: list[Block] = []
    unread: list[int] = []
    for page in pdf_plumber.read_pages(path):
        kind = classify(page)
        if kind == "scanned":
            if ocr is None:
                unread.append(page.number)
                continue
            text = ocr.recognize(pdf_plumber.render_png(path, page.number))
            blocks.append(Block("text", text, {"page": page.number}, ocr=True))
            continue
        if page.text.strip():
            blocks.append(Block("text", page.text, {"page": page.number}))
        for t, rows in enumerate(page.tables, 1):
            for r, row in enumerate(rows, 1):
                blocks.append(
                    Block("table_row", " | ".join(c or "" for c in row),
                          {"page": page.number, "table": f"p{page.number}-t{t}", "row": r})
                )
    return blocks, unread


def normalize_spreadsheet(path: Path) -> list[Block]:
    return [
        Block("cell", str(c.value), {"sheet": c.sheet, "row": c.row, "column": c.column})
        for c in spreadsheet.read_cells(path)
    ]


def normalize_spreadsheet_rows(path: Path) -> list[Block]:
    """One block per non-empty row: "A: Flights | D: passenger.km | E: 0.22928". Keeps sheet and row;
    columns stay readable in the text. Far smaller than one block per cell for table-shaped sources."""
    rows: dict[tuple[str, int], list[str]] = {}
    for c in spreadsheet.read_cells(path):
        rows.setdefault((c.sheet, c.row), []).append(f"{c.column}: {c.value}")
    return [Block("table_row", " | ".join(cells), {"sheet": sh, "row": r}) for (sh, r), cells in rows.items()]
