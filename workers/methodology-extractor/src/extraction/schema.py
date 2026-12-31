"""Pydantic models mirroring specs/001-travel-emissions-mvp/contracts/extraction-draft.schema.json.

The worker only ever produces drafts. Unknown information stays None/unknown, never guessed."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

SCHEMA_VERSION = "1.0"


class Evidence(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source_id: str
    page: int | None = None
    table: str | None = None
    sheet: str | None = None
    row: int | str | None = None
    section: str | None = None
    excerpt: str | None = None
    table_coordinates: dict[str, Any] | None = None


class CrossCheck(BaseModel):
    model_config = ConfigDict(extra="forbid")
    agrees: bool | None = None
    alternative_value: float | str | None = None


class Candidate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    candidate_id: str
    kind: Literal["factor", "rule", "input_requirement", "boundary", "limitation"]
    value: float | str | bool | dict[str, Any] | None = None
    unit: str | None = None
    meaning: str | None = None
    conditions: dict[str, Any] | None = None
    geographic_scope: str | None = None
    temporal_scope: str | None = None
    unknown_fields: list[str] = Field(default_factory=list)
    inferred: bool
    extraction_confidence: float | None = Field(default=None, ge=0, le=1)
    evidence: list[Evidence] = Field(min_length=1)
    cross_check: CrossCheck | None = None


FlagCode = Literal[
    "MISSING_EVIDENCE", "MISSING_UNIT", "OUT_OF_RANGE", "DUPLICATE_OR_CONFLICT",
    "INFERRED_INTERPRETATION", "CROSS_CHECK_DISAGREEMENT", "SCHEMA_ERROR", "LOW_PARSE_QUALITY",
]


class ValidationFlag(BaseModel):
    model_config = ConfigDict(extra="forbid")
    candidate_id: str | None
    code: FlagCode
    severity: Literal["blocker", "warning"]
    message: str | None = None


class Run(BaseModel):
    model_config = ConfigDict(extra="forbid")
    run_id: str
    parser_version: str
    schema_version: str = SCHEMA_VERSION
    model_provider: str | None = None
    model_name: str | None = None
    prompt_version: str | None = None
    cross_check_model: str | None = None


class DraftSource(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source_id: str
    document_checksum: str = Field(pattern=r"^sha256:[0-9a-f]{64}$")


class ExtractionDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    schema_version: str = SCHEMA_VERSION
    run: Run
    source: DraftSource
    candidates: list[Candidate] = Field(default_factory=list)
    validation_flags: list[ValidationFlag] = Field(default_factory=list)

    def to_json_dict(self) -> dict[str, Any]:
        return self.model_dump(mode="json", exclude_none=True)
