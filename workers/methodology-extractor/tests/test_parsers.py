import json
from pathlib import Path

import jsonschema
import openpyxl
import pytest

from evidence.normalize import normalize_pdf, normalize_spreadsheet
from extraction.schema import Candidate, DraftSource, Evidence, ExtractionDraft, Run
from ingestion.dedupe import dedupe
from ingestion.source import SourceFile
from parsers.page_classifier import classify
from parsers.pdf_plumber import PageContent, read_pages

SCHEMA = Path(__file__).parents[3] / "specs/001-travel-emissions-mvp/contracts/extraction-draft.schema.json"


def make_pdf(path: Path) -> None:
    """Two pages built by hand: page 1 has text, page 2 has no content at all."""
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
        None,
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 6 0 R >>",
        b"<< /Length 0 >>\nstream\n\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    stream = b"BT /F1 12 Tf 20 100 Td (Factor 0.25 kg per km) Tj ET"
    objs[3] = b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream"
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    path.write_bytes(bytes(out))


def test_pdf_page_references(tmp_path):
    p = tmp_path / "a.pdf"
    make_pdf(p)
    pages = read_pages(p)
    assert [x.number for x in pages] == [1, 2]
    assert "Factor 0.25" in pages[0].text
    blocks, unread = normalize_pdf(p)
    assert blocks[0].ref == {"page": 1} and "0.25" in blocks[0].text
    assert unread == []  # page 2 is empty, not scanned: nothing to OCR


def test_only_scanned_pages_are_routed_to_ocr():
    mk = lambda chars, imgs: PageContent(1, "", [], chars, imgs)
    assert classify(mk(10, 0)) == "text"
    assert classify(mk(0, 1)) == "scanned"
    assert classify(mk(0, 0)) == "empty"


def test_scanned_page_uses_ocr_backend_or_is_reported(tmp_path, monkeypatch):
    import evidence.normalize as n
    from parsers import pdf_plumber

    page = PageContent(1, "", [], 0, 1)
    monkeypatch.setattr(pdf_plumber, "read_pages", lambda _p: [page])
    monkeypatch.setattr(pdf_plumber, "render_png", lambda _p, _n: b"png")

    class Fake:
        def recognize(self, png):
            assert png == b"png"
            return "scanned words"

    blocks, unread = n.normalize_pdf(tmp_path / "x.pdf", ocr=Fake())
    assert blocks[0].ocr and blocks[0].text == "scanned words" and blocks[0].ref == {"page": 1}
    blocks, unread = n.normalize_pdf(tmp_path / "x.pdf", ocr=None)
    assert blocks == [] and unread == [1]


def test_spreadsheet_sheet_row_column_refs(tmp_path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Air"
    ws["B3"] = 0.123
    ws["A1"] = "hello"
    wb.create_sheet("Other")["C2"] = "x"
    p = tmp_path / "w.xlsx"
    wb.save(p)
    blocks = {(b.ref["sheet"], b.ref["row"], b.ref["column"]): b.text for b in normalize_spreadsheet(p)}
    assert blocks == {("Air", 1, "A"): "hello", ("Air", 3, "B"): "0.123", ("Other", 2, "C"): "x"}


def test_csv_refs(tmp_path):
    p = tmp_path / "d.csv"
    p.write_text("a,b\n1,\n", encoding="utf-8")
    assert {(b.ref["row"], b.ref["column"]): b.text for b in normalize_spreadsheet(p)} == {
        (1, "A"): "a", (1, "B"): "b", (2, "A"): "1",
    }


def test_dedupe_by_checksum(tmp_path):
    a, b, c = (tmp_path / n for n in ("a.csv", "b.csv", "c.csv"))
    a.write_text("same"), b.write_text("same"), c.write_text("other")
    src = [SourceFile.from_path(p, source_id=p.stem, publisher="t", title=p.name) for p in (a, b, c)]
    kept, dropped = dedupe(src)
    assert [s.source_id for s in kept] == ["a", "c"] and dropped == [("b", "a")]
    assert src[0].checksum.startswith("sha256:") and len(src[0].checksum_sha256) == 64


def test_unsupported_source_type_is_rejected(tmp_path):
    p = tmp_path / "x.exe"
    p.write_bytes(b"x")
    with pytest.raises(ValueError):
        SourceFile.from_path(p, source_id="x", publisher="t", title="t")


def test_draft_matches_json_schema_and_requires_evidence(tmp_path):
    p = tmp_path / "w.xlsx"
    wb = openpyxl.Workbook(); wb.active["A1"] = 1; wb.save(p)
    block = normalize_spreadsheet(p)[0]
    draft = ExtractionDraft(
        run=Run(run_id="r1", parser_version="0.1.0"),
        source=DraftSource(source_id="s", document_checksum="sha256:" + "0" * 64),
        candidates=[Candidate(candidate_id="c1", kind="factor", value=1.0, inferred=False, evidence=[block.evidence("s")])],
    )
    jsonschema.validate(json.loads(json.dumps(draft.to_json_dict())), json.loads(SCHEMA.read_text()))
    with pytest.raises(Exception):
        Candidate(candidate_id="c2", kind="factor", inferred=False, evidence=[])
    assert Evidence(source_id="s").page is None


def test_docling_missing_is_a_clear_error(tmp_path):
    from parsers.pdf_docling import parse_pdf_docling
    try:
        import docling  # noqa: F401
    except ImportError:
        with pytest.raises(RuntimeError, match="Docling is not installed"):
            parse_pdf_docling(tmp_path / "x.pdf")


def test_row_blocks_keep_sheet_row_and_column_letters(tmp_path):
    from evidence.normalize import normalize_spreadsheet_rows

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Air"
    ws["A2"], ws["D2"], ws["E2"] = "Flights", "passenger.km", 0.22928
    ws["A1"] = "hdr"
    p = tmp_path / "r.xlsx"
    wb.save(p)
    b = normalize_spreadsheet_rows(p)
    assert [(x.ref, x.text) for x in b] == [
        ({"sheet": "Air", "row": 1}, "A: hdr"),
        ({"sheet": "Air", "row": 2}, "A: Flights | D: passenger.km | E: 0.22928"),
    ]
