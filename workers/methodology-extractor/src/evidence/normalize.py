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
    ctx: tuple[int, ...] = ()  # indices (in the same block list) of the section title / table header this row belongs to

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
            header = len(blocks)  # row 1 is the table header
            for r, row in enumerate(rows, 1):
                blocks.append(
                    Block("table_row", " | ".join(c or "" for c in row),
                          {"page": page.number, "table": f"p{page.number}-t{t}", "row": r},
                          ctx=(header,) if r > 1 else ())
                )
    return blocks, unread


def normalize_spreadsheet(path: Path) -> list[Block]:
    return [
        Block("cell", str(c.value), {"sheet": c.sheet, "row": c.row, "column": c.column})
        for c in spreadsheet.read_cells(path)
    ]


def _is_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _clean(v: Any) -> str:
    return " ".join(str(v).split())  # one physical line per block: the model sees "[n] text"


def normalize_spreadsheet_rows(path: Path) -> list[Block]:
    """One block per non-empty row: "A: Flights | D: passenger.km | E: 0.22928". Keeps sheet and row (CSV: record
    number); columns stay readable in the text. Each row records its context blocks: the latest short
    single-cell line above it (section title) and the table header row (CSV: the first record; sheets: an
    all-text row of 3+ cells followed by a row with a number)."""
    rows: dict[tuple[str, int], list[tuple[str, Any]]] = {}
    for c in spreadsheet.read_cells(path):
        rows.setdefault((c.sheet, c.row), []).append((c.column, c.value))
    keys = list(rows)
    csv_file = path.suffix.lower() == ".csv"
    blocks: list[Block] = []
    sheet, section, header = None, None, ()
    band: tuple[int, int] | None = None  # (block index, row) of the previous all-text row: a header's super-header
    for n, key in enumerate(keys):
        cells = rows[key]
        if key[0] != sheet:
            sheet, section, header, band = key[0], None, (), None
            first = True
        else:
            first = False
        nxt = rows[keys[n + 1]] if n + 1 < len(keys) and keys[n + 1][0] == sheet else None
        is_header = first if csv_file else (
            len(cells) >= 3 and all(isinstance(v, str) for _, v in cells) and nxt is not None
            and any(_is_num(v) for _, v in nxt))
        idx = len(blocks)
        blocks.append(Block("table_row", " | ".join(f"{col}: {_clean(v)}" for col, v in cells),
                            {"sheet": key[0], "row": key[1]},
                            ctx=() if is_header else tuple(i for i in (section, *header) if i is not None)))
        all_text = all(isinstance(v, str) for _, v in cells)
        if is_header:
            # "With RF | Without RF" sitting right above the column names is part of the header.
            header = (band[0], idx) if band and band[1] == key[1] - 1 and not csv_file else (idx,)
        elif len(cells) == 1 and isinstance(cells[0][1], str) and len(cells[0][1]) <= 80:
            section = idx
        band = (idx, key[1]) if all_text and not is_header else None
    return blocks
