"""Source file metadata. Mirrors sources/manifests/manifest.schema.json and the source_documents table."""
from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict

LicenseState = Literal["pending", "approved", "restricted", "rejected"]
MediaType = Literal["pdf", "xlsx", "csv", "html"]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class SourceFile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source_id: str
    publisher: str
    title: str
    path: Path
    media_type: MediaType
    checksum_sha256: str
    source_url: str | None = None
    license_review_status: LicenseState = "pending"
    object_key: str | None = None

    @classmethod
    def from_path(cls, path: Path, **meta) -> "SourceFile":
        suffix = path.suffix.lower().lstrip(".")
        if suffix not in ("pdf", "xlsx", "csv", "html"):
            raise ValueError(f"Unsupported source type: {path.suffix}")
        return cls(path=path, media_type=suffix, checksum_sha256=sha256_file(path), **meta)

    @property
    def checksum(self) -> str:
        return f"sha256:{self.checksum_sha256}"
