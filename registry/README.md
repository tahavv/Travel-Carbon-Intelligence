# Methodology registry

Approved methodology releases live here as YAML packages:

```text
registry/<activity_type>/<methodology_id>/<release>.yaml
registry/PUBLISHED.lock.json     # hash of every published (non-draft) release
registry/schema/                 # JSON Schema for release packages
```

- A package holds data and parameters only; formulas live in reviewed implementation code.
- No value enters a release without a source reference. Never invent factors or placeholders.
- A published release (approved, deprecated, withdrawn) is immutable: its content hash is recorded in
  `PUBLISHED.lock.json` and CI fails if the content changes. Corrections are a new release.
- `pnpm lint:registry` validates schema, identity, placeholders and immutability.
