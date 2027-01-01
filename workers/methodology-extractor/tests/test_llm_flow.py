import json
import os
from pathlib import Path

import openpyxl
import pytest

from extraction.llm_client import (AnthropicClient, GeminiClient, LlmError, OpenAICompatibleClient, _parse_json,
                                   client_from_env)
from ingestion.cli import main
from ingestion.pipeline import make_pipeline, run_on_file
from ingestion.source import SourceFile

CANDS = {"candidates": [{"kind": "factor", "value": 0.07435, "unit": "kgCO2e/passenger.km", "inferred": False,
                         "evidence_block_ids": [0], "conditions": {"cabin": "economy"}}]}
SCHEMA = {"type": "object"}


def recorder(reply):
    calls = []

    def post(url, headers, body):
        calls.append((url, headers, body))
        return reply

    return post, calls


def test_anthropic_request_shape_and_parse():
    post, calls = recorder({"content": [{"type": "text", "text": "x"}, {"type": "tool_use", "input": CANDS}]})
    out = AnthropicClient("m", "KEY", post=post).complete_json("sys", "user", SCHEMA)
    url, headers, body = calls[0]
    assert out == CANDS and url.endswith("/v1/messages") and headers["x-api-key"] == "KEY"
    assert body["tool_choice"] == {"type": "tool", "name": "submit"} and body["tools"][0]["input_schema"] == SCHEMA


def test_openai_compatible_with_custom_base_url_and_fenced_json():
    post, calls = recorder({"choices": [{"message": {"content": "```json\n" + json.dumps(CANDS) + "\n```"}}]})
    out = OpenAICompatibleClient("gpt-x", "KEY", post=post, base_url="http://localhost:11434/v1/").complete_json("s", "u", SCHEMA)
    assert out == CANDS and calls[0][0] == "http://localhost:11434/v1/chat/completions"
    assert calls[0][1]["authorization"] == "Bearer KEY" and "JSON Schema" in calls[0][2]["messages"][1]["content"]


def test_gemini_request_shape_and_parse():
    post, calls = recorder({"candidates": [{"content": {"parts": [{"text": json.dumps(CANDS)}]}}]})
    out = GeminiClient("gemini-x", "KEY", post=post).complete_json("s", "u", SCHEMA)
    assert out == CANDS and calls[0][0].endswith("/v1beta/models/gemini-x:generateContent") and calls[0][1]["x-goog-api-key"] == "KEY"


def test_bad_provider_replies_raise_clear_errors():
    for cls, reply in [(AnthropicClient, {"content": []}), (OpenAICompatibleClient, {}), (GeminiClient, {})]:
        with pytest.raises(LlmError):
            cls("m", "k", post=recorder(reply)[0]).complete_json("s", "u", SCHEMA)
    with pytest.raises(LlmError):
        _parse_json("not json")
    with pytest.raises(LlmError):
        _parse_json("[1]")


def test_client_from_env_selects_provider_and_validates():
    c = client_from_env({"LLM_PROVIDER": "Gemini", "LLM_API_KEY": "k", "LLM_MODEL": "g1"})
    assert (c.provider, c.model) == ("gemini", "g1")
    assert client_from_env({"LLM_PROVIDER": "anthropic", "LLM_API_KEY": "k"}).model == "claude-sonnet-5-5"
    assert client_from_env({"LLM_PROVIDER": "openai", "LLM_BASE_URL": "http://localhost:11434/v1", "LLM_MODEL": "llama"}).provider == "openai"
    c2 = client_from_env({"LLM_CROSSCHECK_PROVIDER": "openai", "LLM_CROSSCHECK_API_KEY": "k", "LLM_CROSSCHECK_MODEL": "m"}, prefix="LLM_CROSSCHECK")
    assert c2.model == "m"
    for env in ({}, {"LLM_PROVIDER": "nope"}, {"LLM_PROVIDER": "openai", "LLM_MODEL": "m"}, {"LLM_PROVIDER": "openai", "LLM_API_KEY": "k"}):
        with pytest.raises(LlmError):
            client_from_env(env)


def make_xlsx(path: Path) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Air"
    ws["A1"] = "Economy class passenger.km Without RF 0.07435"
    wb.save(path)


class Fake:
    provider, model = "fake", "fake-1"

    def complete_json(self, system, user, schema):
        return CANDS


def test_full_flow_from_a_file_to_a_draft_package(tmp_path):
    f = tmp_path / "s.xlsx"
    make_xlsx(f)
    src = SourceFile.from_path(f, source_id="s", publisher="P", title="T")
    draft, pkg = run_on_file(f, src, Fake(), Fake())
    assert pkg["status"] == "draft" and pkg["factors"][0]["value"] == 0.07435
    assert draft.candidates[0].evidence[0].sheet == "Air" and draft.candidates[0].cross_check.agrees
    assert not [x for x in draft.validation_flags if x.severity == "blocker"]


def test_cli_extract_writes_draft_and_report(tmp_path, monkeypatch, capsys):
    f = tmp_path / "s.xlsx"
    make_xlsx(f)
    import ingestion.cli as cli
    monkeypatch.setattr(cli, "client_from_env", lambda prefix="LLM": Fake())
    out = tmp_path / "o"
    assert main(["extract", str(f), "--source-id", "s", "--publisher", "P", "--title", "T", "--out", str(out)]) == 0
    assert json.loads((out / "draft.json").read_text())["package"]["status"] == "draft"
    assert "cannot be calculated or published" in (out / "report.md").read_text()
    assert "1 candidates, 0 blockers" in capsys.readouterr().out


def test_cli_reports_missing_config_without_a_traceback(tmp_path, monkeypatch, capsys):
    f = tmp_path / "s.xlsx"
    make_xlsx(f)
    for k in list(os.environ):
        if k.startswith("LLM_"):
            monkeypatch.delenv(k)
    assert main(["extract", str(f), "--source-id", "s", "--publisher", "P", "--title", "T"]) == 2
    assert "LLM_PROVIDER" in capsys.readouterr().err


def test_queue_to_review_through_postgres(tmp_path):
    psycopg = pytest.importorskip("psycopg")
    url = os.environ.get("DATABASE_URL")
    if not url:
        pytest.skip("DATABASE_URL not set")
    try:
        conn = psycopg.connect(url, autocommit=True)
    except Exception:
        pytest.skip("database not reachable")
    from ingestion.pg_store import PgStore
    from ingestion.runner import run_once

    f = tmp_path / "s.xlsx"
    make_xlsx(f)
    sha = SourceFile.from_path(f, source_id="s", publisher="P", title="T").checksum_sha256
    # unique checksum per test run, file bytes stay the same: store a distinct recorded sum and a matching fetch
    sid = conn.execute(
        "INSERT INTO source_documents (publisher,title,object_key,checksum_sha256,media_type,license_review_status) "
        "VALUES ('P','llmflow-test','k',%s,'xlsx','approved') ON CONFLICT (checksum_sha256) DO UPDATE SET title='llmflow-test' RETURNING id",
        (sha,)).fetchone()[0]
    rid = conn.execute("INSERT INTO extraction_runs (source_document_id) VALUES (%s) RETURNING id", (sid,)).fetchone()[0]
    stored = {}

    class Put:
        def put(self, key, data):
            stored[key] = data

    try:
        did = run_once(PgStore(conn), Put(), make_pipeline(conn, lambda _k: f.read_bytes(), Fake()))
        row = conn.execute("SELECT status, output_object_key FROM extraction_runs WHERE id=%s", (rid,)).fetchone()
        assert did and row[0] == "review" and row[1] in stored
        assert json.loads(stored[row[1]])["package"]["status"] == "draft"
        meta = conn.execute("SELECT model_provider, model_name, prompt_version FROM extraction_runs WHERE id=%s", (rid,)).fetchone()
        assert meta == ("fake", "fake-1", "v2")  # the run row records which model and prompt produced it
    finally:
        conn.execute("DELETE FROM extraction_runs WHERE id=%s", (rid,))
        conn.execute("DELETE FROM source_documents WHERE id=%s AND title='llmflow-test'", (sid,))
        conn.close()


def test_http_post_retries_transient_errors_but_not_client_errors(monkeypatch):
    import io
    import urllib.error

    import extraction.llm_client as m

    monkeypatch.setattr(m.time, "sleep", lambda _s: None)
    calls = []

    class Resp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            pass

    def flaky(req, timeout):
        calls.append(timeout)
        if len(calls) < 3:
            raise urllib.error.URLError("timed out")
        return Resp(b'{"ok": 1}')

    monkeypatch.setattr(m.urllib.request, "urlopen", flaky)
    assert m._http_post("http://x", {}, {}, timeout=5) == {"ok": 1} and len(calls) == 3

    def bad_request(req, timeout):
        calls.append(0)
        raise urllib.error.HTTPError("http://x", 400, "bad", {}, io.BytesIO(b"nope"))

    calls.clear()
    monkeypatch.setattr(m.urllib.request, "urlopen", bad_request)
    with pytest.raises(LlmError, match="HTTP 400"):
        m._http_post("http://x", {}, {}, timeout=5)
    assert len(calls) == 1


def test_excerpt_and_blocks_commands_need_no_llm(tmp_path, capsys):
    f = tmp_path / "big.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Air"
    for r in range(1, 11):
        ws.cell(row=r, column=1, value=f"row {r}")
    wb.save(f)
    small = tmp_path / "small.xlsx"
    assert main(["excerpt", str(f), "--sheet", "Air", "--rows", "4-5", "--out", str(small)]) == 0
    assert main(["blocks", str(small)]) == 0
    out = capsys.readouterr().out
    assert "row 4" in out and "row 5" in out and "row 3" not in out and "row 6" not in out


def test_trace_dir_records_prompt_and_answer_without_secrets(tmp_path):
    post, _ = recorder({"choices": [{"message": {"content": json.dumps(CANDS)}}]})
    env = {"LLM_PROVIDER": "openai", "LLM_API_KEY": "SECRET-KEY-123", "LLM_MODEL": "m", "LLM_TRACE_DIR": str(tmp_path)}
    client = client_from_env(env, post=post)
    assert client.complete_json("SYS", "USER TEXT", SCHEMA) == CANDS
    req = json.loads((tmp_path / "001-primary-request.json").read_text())
    res = json.loads((tmp_path / "001-primary-response.json").read_text())
    assert req["system"] == "SYS" and "USER TEXT" in req["user"] and res["response"] == CANDS
    assert "SECRET-KEY-123" not in (tmp_path / "001-primary-request.json").read_text() + (tmp_path / "001-primary-response.json").read_text()
