"""XLSX/CSV cell reader keeping sheet, row and column references (1-based, like the sheet itself)."""
from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from pathlib import Path

import openpyxl
from openpyxl.utils import get_column_letter


@dataclass(frozen=True)
class Cell:
    sheet: str
    row: int
    column: str
    value: object


def decode_csv(raw: bytes) -> str:
    """UTF-8 (with or without BOM), else Windows-1252: the ADEME Base Carbone export is not UTF-8."""
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("cp1252", errors="replace")


def sniff_delimiter(text: str) -> str:
    first = text.split("\n", 1)[0]
    return max(";,\t|", key=first.count)


def read_cells(path: Path) -> list[Cell]:
    if path.suffix.lower() == ".csv":
        text = decode_csv(path.read_bytes())
        csv.field_size_limit(2**27)
        # Row number = CSV record number (record 1 is the header); quoted fields may span several lines.
        return [
            Cell(path.name, r, get_column_letter(c), v)
            for r, row in enumerate(csv.reader(io.StringIO(text, newline=""), delimiter=sniff_delimiter(text)), 1)
            for c, v in enumerate(row, 1)
            if v.strip() != ""
        ]
    # data_only: the published value, not the formula. read_only keeps big workbooks cheap.
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        return [
            Cell(ws.title, r, get_column_letter(c), v)
            for ws in wb.worksheets
            for r, row in enumerate(ws.iter_rows(values_only=True), 1)
            for c, v in enumerate(row, 1)
            if v is not None
        ]
    finally:
        wb.close()
