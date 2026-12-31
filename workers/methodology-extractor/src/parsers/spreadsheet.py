"""XLSX/CSV cell reader keeping sheet, row and column references (1-based, like the sheet itself)."""
from __future__ import annotations

import csv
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


def read_cells(path: Path) -> list[Cell]:
    if path.suffix.lower() == ".csv":
        with path.open(newline="", encoding="utf-8-sig") as f:
            return [
                Cell(path.name, r, get_column_letter(c), v)
                for r, row in enumerate(csv.reader(f), 1)
                for c, v in enumerate(row, 1)
                if v != ""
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
