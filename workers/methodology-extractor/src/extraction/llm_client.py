"""Provider-neutral structured-output client. Implementations only return parsed JSON."""
from __future__ import annotations

import os
from typing import Any, Protocol


class LlmClient(Protocol):
    provider: str
    model: str

    def complete_json(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]: ...


class AnthropicClient:
    """Uses a forced tool call so the model must answer with schema-shaped JSON.
    Needs `pip install anthropic` and ANTHROPIC_API_KEY. Not exercised by the test suite."""

    provider = "anthropic"

    def __init__(self, model: str, api_key: str | None = None) -> None:
        self.model = model
        self._key = api_key or os.environ.get("ANTHROPIC_API_KEY")
        if not self._key:
            raise RuntimeError("ANTHROPIC_API_KEY is not set")

    def complete_json(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]:
        import anthropic  # lazy: optional dependency

        msg = anthropic.Anthropic(api_key=self._key).messages.create(
            model=self.model,
            max_tokens=8000,
            temperature=0,
            system=system,
            messages=[{"role": "user", "content": user}],
            tools=[{"name": "submit", "description": "Submit the extraction", "input_schema": schema}],
            tool_choice={"type": "tool", "name": "submit"},
        )
        for block in msg.content:
            if block.type == "tool_use":
                return dict(block.input)
        raise RuntimeError("Model returned no structured output")
