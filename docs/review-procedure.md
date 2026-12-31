# Methodology review procedure

A draft (hand-written or machine-extracted) becomes an approved release only through a Git pull request.
Approver may be a human or an AI agent acting under the product owner's delegation (constitution v2.0.0).
The approval is recorded in the PR and in `registry/<activity>/DECISIONS.md`; the approver and whether it is human or AI must be named.

## Steps
1. Draft lands as `status: draft` under `registry/<activity>/<methodology>/<release>.yaml` with a `SELECTION.md` and `RULES.md`.
2. `pnpm lint:registry` and the golden tests pass (CI runs them on every registry PR).
3. Reviewer completes the checklist below, independently of whoever produced the draft.
4. Reviewer sets `status: approved`, runs `cd packages/methodology-sdk && pnpm exec tsx src/cli.ts lock`, commits the lock entry.
5. After merge, `POST /internal/releases/:id/publish` records the state in the database (needs a standing approve decision and `ci_status: passed`).
   Published releases are immutable; corrections are a new release.

## Source-verification checklist
- [ ] Source file is in object storage; checksum in `sources/manifests/` matches the file.
- [ ] Licence reviewed and recorded; attribution requirement noted.
- [ ] Every factor value re-read from the source cell/row (not from the draft); sample at least all values for small tables.
- [ ] Units, per-what basis, and gas/lifecycle boundaries match the source wording.
- [ ] Conditions (haul, class, band edges...) match the source; unknowns are `unknown`/null, never guessed.
- [ ] `inferred` items each have a written justification.
- [ ] No other data in the release that has no evidence.
- [ ] Golden fixtures cite a source, or are labelled derived.
- [ ] Limitations list everything not published or not verified.
- [ ] PR states which constitution principles it touches and confirms no invented data.
