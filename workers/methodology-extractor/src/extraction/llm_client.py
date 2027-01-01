"""Provider-neutral structured-output clients, chosen at runtime from the environment.

LLM_PROVIDER  anthropic | openai | gemini        (openai also covers any OpenAI-compatible server)
LLM_API_KEY   the provider key (never logged)
LLM_MODEL     model id (anthropic defaults to claude-sonnet-5-5; others must be set)
LLM_BASE_URL  optional; for OpenAI-compatible servers (Ollama, vLLM, Groq, Together, Mistral, ...)

Plain HTTP via the standard library: no SDK is needed. Whatever the provider returns is validated
afterwards by extract.py, so a provider that ignores the schema still cannot slip in bad data."""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Protocol

Post = Callable[[str, dict[str, str], dict[str, Any]], dict[str, Any]]


class LlmError(RuntimeError):
    pass


class LlmClient(Protocol):
    provider: str
    model: str

    def complete_json(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]: ...


def _http_post(url: str, headers: dict[str, str], body: dict[str, Any], timeout: float | None = None,
               retries: int | None = None) -> dict[str, Any]:
    """One POST with bounded retry on timeouts, network errors, 429 and 5xx. Other 4xx fail at once."""
    timeout = timeout or float(os.environ.get("LLM_TIMEOUT", "180"))
    retries = int(os.environ.get("LLM_RETRIES", "4")) if retries is None else retries
    req = urllib.request.Request(url, json.dumps(body).encode(), {"content-type": "application/json", **headers})
    last = ""
    for attempt in range(retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310 - fixed https endpoints or an operator-set base URL
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            # Body may echo request details but never the key (sent in a header); keep it short.
            last = f"LLM HTTP {e.code}: {e.read()[:300].decode('utf-8', 'replace')}"
            if e.code != 429 and e.code < 500:
                raise LlmError(last) from None
        except (urllib.error.URLError, TimeoutError) as e:
            last = f"LLM request failed: {e}"
        if attempt < retries:
            time.sleep(3 * 2**attempt)
    raise LlmError(f"{last} (after {retries + 1} attempts)")


def _parse_json(text: str) -> dict[str, Any]:
    t = text.strip()
    if t.startswith("```"):
        t = t.split("\n", 1)[1].rsplit("```", 1)[0]
    try:
        out = json.loads(t)
    except json.JSONDecodeError as e:
        raise LlmError(f"Model did not return JSON: {e}") from None
    if not isinstance(out, dict):
        raise LlmError("Model returned JSON that is not an object")
    return out


def _with_schema(user: str, schema: dict[str, Any]) -> str:
    return f"{user}\n\nReturn ONLY a JSON object matching this JSON Schema:\n{json.dumps(schema)}"


class AnthropicClient:
    provider = "anthropic"
    usage: dict[str, Any] | None = None  # tokens the provider reported for the last call, if it reports them

    def __init__(self, model: str, api_key: str, post: Post = _http_post, base_url: str | None = None) -> None:
        self.model, self._key, self._post = model, api_key, post
        self._url = (base_url or "https://api.anthropic.com") + "/v1/messages"

    def complete_json(self, system, user, schema):
        # A forced tool call makes the model answer with schema-shaped JSON.
        res = self._post(self._url, {"x-api-key": self._key, "anthropic-version": "2023-06-01"}, {
            "model": self.model, "max_tokens": 8000, "temperature": 0, "system": system,
            "messages": [{"role": "user", "content": user}],
            "tools": [{"name": "submit", "description": "Submit the extraction", "input_schema": schema}],
            "tool_choice": {"type": "tool", "name": "submit"},
        })
        u = res.get("usage") or {}
        self.usage = {"input_tokens": u.get("input_tokens"), "output_tokens": u.get("output_tokens")}
        for b in res.get("content", []):
            if b.get("type") == "tool_use":
                return dict(b["input"])
        raise LlmError("Anthropic returned no structured output")


class OpenAICompatibleClient:
    provider = "openai"
    usage: dict[str, Any] | None = None

    def __init__(self, model: str, api_key: str, post: Post = _http_post, base_url: str | None = None) -> None:
        self.model, self._key, self._post = model, api_key, post
        self._url = (base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"

    def complete_json(self, system, user, schema):
        res = self._post(self._url, {"authorization": f"Bearer {self._key}"}, {
            "model": self.model, "temperature": 0, "response_format": {"type": "json_object"},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": _with_schema(user, schema)}],
        })
        u = res.get("usage") or {}
        self.usage = {"input_tokens": u.get("prompt_tokens"), "output_tokens": u.get("completion_tokens")}
        try:
            return _parse_json(res["choices"][0]["message"]["content"])
        except (KeyError, IndexError, TypeError):
            raise LlmError("OpenAI-compatible response had no message content") from None


class GeminiClient:
    provider = "gemini"
    usage: dict[str, Any] | None = None

    def __init__(self, model: str, api_key: str, post: Post = _http_post, base_url: str | None = None) -> None:
        self.model, self._key, self._post = model, api_key, post
        self._base = (base_url or "https://generativelanguage.googleapis.com").rstrip("/")

    def complete_json(self, system, user, schema):
        res = self._post(f"{self._base}/v1beta/models/{self.model}:generateContent", {"x-goog-api-key": self._key}, {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": _with_schema(user, schema)}]}],
            "generationConfig": {"temperature": 0, "responseMimeType": "application/json"},
        })
        u = res.get("usageMetadata") or {}
        self.usage = {"input_tokens": u.get("promptTokenCount"), "output_tokens": u.get("candidatesTokenCount")}
        try:
            return _parse_json(res["candidates"][0]["content"]["parts"][0]["text"])
        except (KeyError, IndexError, TypeError):
            raise LlmError("Gemini response had no text") from None


PROVIDERS = {"anthropic": AnthropicClient, "openai": OpenAICompatibleClient, "gemini": GeminiClient}
DEFAULT_MODELS = {"anthropic": "claude-sonnet-5-5"}


class TracingClient:
    """Wraps a client and writes every model call to LLM_TRACE_DIR as NNN-request.json / NNN-response.json
    (system prompt, user prompt, JSON schema, parsed answer or error, timing). Headers and API keys are never written."""

    def __init__(self, inner: LlmClient, directory: str, label: str = "primary") -> None:
        self._inner, self._dir, self._label = inner, Path(directory), label
        self.provider, self.model = inner.provider, inner.model
        self._dir.mkdir(parents=True, exist_ok=True)

    def complete_json(self, system, user, schema):
        n = len(list(self._dir.glob("*-request.json"))) + 1
        stem = f"{n:03d}-{self._label}"
        meta = {"label": self._label, "provider": self.provider, "model": self.model,
                "time": datetime.now(timezone.utc).isoformat()}
        (self._dir / f"{stem}-request.json").write_text(
            json.dumps({**meta, "system": system, "user": user, "schema": schema}, indent=2, ensure_ascii=False), encoding="utf-8")
        t0 = time.monotonic()
        try:
            out = self._inner.complete_json(system, user, schema)
            self.usage = getattr(self._inner, "usage", None)
            res = {**meta, "seconds": round(time.monotonic() - t0, 2), "response": out}
            return out
        except Exception as e:
            res = {**meta, "seconds": round(time.monotonic() - t0, 2), "error": str(e)}
            raise
        finally:
            (self._dir / f"{stem}-response.json").write_text(json.dumps(res, indent=2, ensure_ascii=False), encoding="utf-8")


class CallLog:
    """Numbered record of the model calls of one run, shared by the primary and cross-check clients."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []

    def next_n(self) -> int:
        return len(self.calls) + 1


class ObjectTracingClient:
    """Like TracingClient but writes to object storage: extractions/<run>/llm/NNN-request.json and
    NNN-response.json (same body format, never headers or keys). Each call is appended to `log.calls` as
    { n, request_key, response_key, ms } for the Extract stage details."""

    def __init__(self, inner: LlmClient, put: Callable[[str, bytes], None], run_id: str, log: CallLog,
                 label: str = "primary") -> None:
        self._inner, self._put, self._run, self.log, self._label = inner, put, run_id, log, label
        self.provider, self.model = inner.provider, inner.model

    def complete_json(self, system, user, schema):
        n = self.log.next_n()
        base = f"extractions/{self._run}/llm/{n:03d}"
        meta = {"label": self._label, "provider": self.provider, "model": self.model,
                "time": datetime.now(timezone.utc).isoformat()}
        req_key, res_key = f"{base}-request.json", f"{base}-response.json"
        self._put(req_key, json.dumps({**meta, "system": system, "user": user, "schema": schema}, indent=2,
                                      ensure_ascii=False).encode())
        t0 = time.monotonic()
        try:
            out = self._inner.complete_json(system, user, schema)
            self.usage = getattr(self._inner, "usage", None)
            res: dict[str, Any] = {**meta, "seconds": round(time.monotonic() - t0, 2), "response": out}
            return out
        except Exception as e:
            res = {**meta, "seconds": round(time.monotonic() - t0, 2), "error": str(e)}
            raise
        finally:
            self._put(res_key, json.dumps(res, indent=2, ensure_ascii=False).encode())
            self.log.calls.append({"n": n, "request_key": req_key, "response_key": res_key,
                                   "ms": int((time.monotonic() - t0) * 1000)})


def client_from_env(env: dict[str, str] | None = None, prefix: str = "LLM", post: Post = _http_post,
                    model: str | None = None) -> LlmClient:
    """Builds a client from LLM_PROVIDER / LLM_API_KEY / LLM_MODEL / LLM_BASE_URL.
    Use prefix="LLM_CROSSCHECK" for an independent second model."""
    e = os.environ if env is None else env
    provider = e.get(f"{prefix}_PROVIDER", "").strip().lower()
    if provider not in PROVIDERS:
        raise LlmError(f"{prefix}_PROVIDER must be one of {sorted(PROVIDERS)}")
    key = e.get(f"{prefix}_API_KEY", "").strip()
    base = e.get(f"{prefix}_BASE_URL", "").strip() or None
    if not key and not (provider == "openai" and base):  # local OpenAI-compatible servers may need no key
        raise LlmError(f"{prefix}_API_KEY is not set")
    model = model or e.get(f"{prefix}_MODEL", "").strip() or DEFAULT_MODELS.get(provider, "")
    if not model:
        raise LlmError(f"{prefix}_MODEL is required for provider {provider}")
    client = PROVIDERS[provider](model, key, post=post, base_url=base)
    trace = e.get("LLM_TRACE_DIR", "").strip()
    return TracingClient(client, trace, "primary" if prefix == "LLM" else prefix.removeprefix("LLM_").lower()) if trace else client
