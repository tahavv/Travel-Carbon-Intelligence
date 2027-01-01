# Production readiness review

Date: 2027-01-01. Reviewer: Claude (AI, under the owner's delegation; not a human review). Scope: API + registry as of Phase 10. Verdict: **not ready for public production**. Ready for a private/staging deployment with the blockers below tracked.

## Blockers (must be closed or explicitly accepted by the owner)

| # | Area | Finding |
|---|---|---|
| B1 | Storage | Object storage client is an unsigned PUT (works only on local SeaweedFS). A SigV4 client is needed for any real S3. |
| B2 | Extraction | The live LLM path (prompt v2, cross-check, queue) is unverified: Gemini quota was exhausted. ADR 0004 has no live numbers. Extraction is only an aid; approved releases do not depend on it, but the worker must not be declared production-ready. |
| B3 | Provider | Google TIM never called live (no key in CI, ShareAlike terms unconfirmed). Provider results are deliberately not stored. |
| B4 | Hosting | No hosting provider, TLS termination or network policy for `/internal/*` is chosen. |
| B5 | Backups | `docs/ops/backup-restore.md` is written but no restore drill has been run. |
| B6 | CI | GitHub Actions workflows (incl. new secret scan) have never been run on GitHub. |

## Security

- Done: hashed API keys with revocation, tenant boundary on records, separate internal credential, rate limits, upload validation (size, base64, magic bytes), production config check, request logs without headers/bodies/query, secret scan in CI, `.env` ignored.
- Known limits: rate limits are per process; no key scopes/expiry; no CORS policy set (API is server-to-server); unsigned storage (B1).
- Incident note: during development a provider key was printed once in a local test log. It lives only in a local session log, not in Git. Rotate it before production use.

## Licensing

- DEFRA (OGL-UK-3.0) and ADEME releases approved with recorded license review; the redistribution guard withholds source text for `pending`/`rejected` licenses in audit exports.
- OurAirports data release approved. Country-code mapping manifest is `restricted`: keep attribution. TIM: CC BY-SA 4.0, not retained (ADR 0005).
- Not verified by a lawyer.

## Retention and data

- Calculation records are append-only and kept indefinitely (ADR 0005). They hold no traveller identity. A deletion procedure must exist before any personal data is added.

## Observability

- Done: JSON request logs with request id, client id, calculation id and error code; `/internal/metrics` (requests, latency, methodology usage, unsupported inputs, provider failures, extraction outcomes); `/internal/providers/health`, separate from `/ready`.
- Limits: counters reset on restart; provider health is passive (no probe calls); no alert rules defined.

## Rollback

- Releases are immutable; a bad release is withdrawn (new status), never edited, and withdrawn releases are never recomputed. API rollback = redeploy the previous build; migrations are additive and have `Down` sections, but `calculation_records` down-migration drops history: do not run it in production.

## Not verified

Load/performance (no load test run), GitHub Actions, live LLM/TIM/S3, Docling, Tesseract, restore drill.
