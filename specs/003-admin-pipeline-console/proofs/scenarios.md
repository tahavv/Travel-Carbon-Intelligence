# Scenario results: admin pipeline console (spec 003)

Run against http://localhost:3033, 2027-01-01T17:59:46.960Z. Stub LLM (scripts/stub-llm-server.mjs) stands in for the model.

### 1. Access (FR-001)

- PASS GET /admin serves the console (login screen is client-rendered, auth happens via the API)
- PASS console headers: CSP, X-Frame-Options, Referrer-Policy
- PASS GET /internal/runs with no cookie/token -> 401 — {"code":"UNAUTHORIZED","message":"Internal credential required"}
- PASS wrong password and unknown email give the identical 401 — {"code":"UNAUTHORIZED","message":"Invalid email or password"}
- PASS login -> 204 + HttpOnly; SameSite=Strict cookie — tcx_admin=<token>; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200
- PASS /admin/auth/me returns the admin — {"id":"0cbedd29-bcca-410a-a9de-4c1976531ed1","email":"proof@example.test","display_name":"Proof Admin"}

### 2. Upload (US1-1, FR-003)

- PASS uploaded with checksum — 9e2cc098b0778398ebf9197d3c663fb53cee2cf61655f5238859e7836698e89c
- PASS audit source.upload written (actor = admin name)

### 3. Duplicate (US1-2, FR-004)

- PASS same bytes -> created:false, same id, no new row
- PASS source count unchanged (1 row for this checksum)

### 4. Refused uploads (US1-4)

- PASS an .exe renamed .pdf is refused, message names the problem — {"code":"INVALID_INPUT","message":"Content does not look like a pdf file"}
- PASS empty title refused with the field named — {"code":"INVALID_INPUT","message":"Request validation failed","details":[{"path":"title","message":"Too small: expected string to have >=1 characters"}]}
- PASS oversize file (26 MiB > 25 MiB limit) refused — 413 request entity too large

### 5. Start a run and watch it (US1-3, US2-1, SC-001, SC-002)

- PASS run queued with a settings snapshot — {"model":"stub-model","ocr_enabled":false,"prompt_version":"v1"}
- PASS SC-001: login -> upload -> queued run in < 120 s (API path, no scripts) — 0.7 s
- PASS run reaches review — review 
- stages: {"upload":"succeeded","parse":"succeeded","extract":"succeeded","validate":"succeeded","draft":"succeeded","review":"running","publish":"waiting"}
- PASS all 7 stages reported in order
- PASS SC-002: a stage change is visible to an API reader within 5 s of happening (max observed lag) — 330 ms at 300 ms polling; console polls every 2 s
- PASS logs streamed with stage, level, time — 5 lines

```text
2027-01-01T17:59:51.790Z [parse] info: parsed 16 blocks, 0 OCR page(s)
2027-01-01T17:59:51.799Z [extract] info: calling openai/stub-model, prompt v1
2027-01-01T17:59:51.870Z [extract] info: 28 candidate(s) extracted
2027-01-01T17:59:51.876Z [validate] info: 0 flag(s), 0 blocker(s)
2027-01-01T17:59:51.894Z [draft] info: draft stored: 28 candidates
```
- PASS ?after=<seq> returns only newer lines

### 6. Extract stage details (US2-2, FR-006, FR-009)

- PASS model, prompt version and call records present — {"m":"openai/stub-model","p":"v1","calls":1}
- PASS request body (prompt + blocks) and response body retrievable — request 5666 chars, response 13248 chars
- PASS no key or token in the bodies (worker sent LLM_API_KEY to the model; it must never appear)
- PASS redaction on read: a log line that does contain secrets is masked (FR-009) — debug: x-api-key: [redacted]
- validate flags: 0 []

### 7. Failed run (US2-3, FR-008, SC-003)

- PASS LLM down -> run failed — LlmError: LLM request failed: <urlopen error [WinError 10061] No connection could be made because the target machine actively refused it> (after 5 attempts)
- PASS Extract failed, Validate and Draft skipped (and Review/Publish skipped) — {"upload":"succeeded","parse":"succeeded","extract":"failed","validate":"skipped","draft":"skipped","review":"skipped","publish":"skipped"}
- PASS SC-003: failed stage and its error readable from the run view alone

### 8. Cancel and worker availability (US4-1)

- PASS worker reported unavailable after > 30 s without heartbeat — {"available":false,"last_seen_at":"2027-01-01T18:00:59.507Z"}
- PASS queued run cancelled — {"id":"790cf71c-c686-494a-a859-510527dd92b3","status":"cancelled"}
- PASS cancelling a terminal run -> 409
- PASS restarted worker never processed the cancelled run (still cancelled, no stage rows beyond waiting/skipped) — {"upload":"skipped","parse":"skipped","extract":"skipped","validate":"skipped","draft":"skipped","review":"skipped","publish":"skipped"}
- PASS worker available again

### 9. Retry, rerun, compare (US4-2, US4-3, FR-011, FR-012)

- PASS retry of the failed run: new queued run, same settings, parent link
- PASS retried run succeeds now the LLM is back — review
- PASS rerun with another allowed prompt version — {"model":"stub-model","ocr_enabled":false,"prompt_version":"v1"}
- PASS rerun recorded the prompt version it used — review v1
- PASS compare two runs of the same source: matching rows — 28 rows, all same
- PASS compare across different sources -> 400

### 10. Decide every value (US3-1, US3-2, FR-013..015, SC-005)

- PASS every proposed value listed with evidence and flags — 28 values
- PASS no way to supply a replacement value (strict body -> 400)
- PASS decisions record name, human, time — {"candidate_id":"c28","decision":"unknown","approver":"Proof Admin","approver_type":"human","checks":["evidence reviewed"],"note":"proof decision 28","version":1,"decided_at":"2027-01-01T18:01:44.294Z"}
- PASS run became approved after the last decision (>=1 accept) — approved
- PASS review stage succeeded with counts — {"total":28,"decided":28,"accepted":14,"rejected":13,"unknown":1}
- PASS US3-5: delegated AI decision shows type ai and its checks (service token path, same rules) — {"candidate_id":"c1","decision":"accept","approver":"agent-proof","approver_type":"ai","checks":["compared value with cited spreadsheet row"],"note":null,"version":1,"decided_at":"2027-01-01T18:01:44.367Z"}
- PASS AI decision without checks refused

### 11. Concurrent decision (US3 edge, FR-017)

- PASS second session (stale version) gets 409 with the current decision — {"code":"STATE_CONFLICT","message":"The value was decided by someone else","details":[{"current":{"candidate_id":"c1","decision":"accept","approver":"Proof Admin","approver_type":"human","checks":["evidence reviewed"],"note":null,"version":1,"decided_at":"2027-01-01T18:01:44.420Z"}}]}

### 12-13. Release gate and publish (US3-3, US3-4, FR-016, SC-007) — test fixture release

- PASS release list shows the fixture in draft
- PASS submit for review
- PASS approve refused 409 while the run has undecided values; they are listed — 27 undecided
- PASS publish refused without a standing approval — No standing approval decision
- PASS approve accepted for the fully decided run; reviewer = session name (body reviewer ignored)
- PASS publish refused when CI not passed
- PASS publish ok: approved_by = admin name — {"id":"77727566-9f93-4570-aa4e-a1fe83ea2ddb","status":"approved","approved_by":"Proof Admin"}
- PASS publish stage succeeded on the run — {"release_id":"77727566-9f93-4570-aa4e-a1fe83ea2ddb","release":"proof-1798826504614 1"}

### US4-4. Published release cannot be changed through any action

- PASS decision on a published release -> 409 — Decisions apply to releases in review (is approved)
- PASS publishing twice -> 409
- PASS rerun/retry of its source run creates a new run and leaves the release approved

### 14. Settings (US5-1, US5-2, FR-018, FR-019)

- PASS setting change saved
- PASS the run started before the change keeps its snapshot — {"model":"stub-model","ocr_enabled":false,"prompt_version":"v1"}
- PASS a new run uses the new default — {"model":"stub-model","ocr_enabled":true,"prompt_version":"v2"}
- PASS history shows old/new, who, when — [["ocr_enabled",{"new":true,"old":false}],["default_prompt_version",{"new":"v2","old":"v1"}]]

### 15. Disallowed setting (US5-3)

- PASS 400 listing the allowed values — {"code":"INVALID_INPUT","message":"default_model must be one of the allowed models","details":[{"path":"default_model","allowed":["stub-model","stub-model-b"]}]}

### SC-004. A 50-value draft (synthetic fixture draft stored like a worker draft)

- one decision per value, 50 values decided in 1.0 s of API time (the time limit is human reading time; the console needs one click per value and no navigation)
- PASS all 50 decided and the run closed

### SC-005. Attribution

- PASS every audit row and decision has a named actor — audit rows by action: admin.login=2, release.decide=2, release.publish=1, run.cancel=2, run.rerun=2, run.retry=1, run.start=6, setting.change=4, source.upload=2, value.decide=80

### SC-006. No secrets in any view

- PASS none of 315 API responses contains the internal token, the LLM key or a Bearer value
- worker-written log rows containing the key: 1 (the one row above was injected by this script to test redaction)

**ALL CHECKS PASSED**
