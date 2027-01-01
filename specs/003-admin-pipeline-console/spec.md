# Feature Specification: Admin Pipeline Console

**Feature Branch**: `003-admin-pipeline-console`

**Created**: 2027-01-01

**Status**: Draft

**Input**: User description: "Admin console for document pipeline operation and approval + LLM
pipeline view: the worker flow shown as a pipeline, with logs and interaction for each stage"

## User Scenarios & Testing *(mandatory)*

Pipeline stages referenced below, in order: **Upload** (document received, checksum, duplicate
check) → **Parse** (text blocks, OCR where needed) → **Extract** (LLM proposes values) →
**Validate** (each value checked against the cited source text) → **Draft** (draft package and
report produced) → **Review** (per-value decisions) → **Publish** (approved release created).

### User Story 1 - Upload a source document and start extraction (Priority: P1)

An admin signs in, uploads a methodology source document (PDF or spreadsheet) with its metadata
(publisher, title, version, license status), and starts an extraction run for it. The console
confirms the upload, flags if the same document was already uploaded, and shows the new run as
queued.

**Why this priority**: Today this requires scripts and raw API calls; it is the entry point for
every other story.

**Independent Test**: Sign in, upload a document, start a run, and see it listed as queued with
the document's checksum and metadata.

**Acceptance Scenarios**:

1. **Given** a signed-in admin, **When** they upload a supported document with required metadata,
   **Then** the document is stored and listed with its checksum and metadata.
2. **Given** a document identical to one already uploaded, **When** the admin uploads it, **Then**
   the console says it is a duplicate and links to the existing document instead of storing it
   again.
3. **Given** an uploaded document, **When** the admin starts an extraction run, **Then** a run
   appears with status queued and the run settings used (model, prompt version).
4. **Given** an unsupported file type, an oversize file, or missing required metadata, **When** the
   admin submits, **Then** the upload is refused with a message naming the problem.

---

### User Story 2 - Watch a run as a pipeline with live logs (Priority: P1)

The admin opens a run and sees the stages as a connected flow. Each stage shows its status
(waiting, running, succeeded, failed, skipped), start and end time, and duration. Selecting a stage
shows its log lines as they are written and its details: for Parse, the block and OCR counts and
unreadable pages; for Extract, the model, prompt version, and the exact input sent and output
received; for Validate, each flagged value with the reason. The view updates while the run
progresses without a manual refresh.

**Why this priority**: The core request: seeing what the LLM step did and why a run failed,
without reading files on the server.

**Independent Test**: Start a run, open it, and watch stages change status and logs appear until
the run finishes or fails; open the Extract stage and read the input and output.

**Acceptance Scenarios**:

1. **Given** a running run, **When** the admin opens it, **Then** every stage is shown in order with
   its current status, and the running stage's logs appear as they are produced.
2. **Given** a finished run, **When** the admin selects the Extract stage, **Then** they see the
   model, prompt version, input sent, output received, and duration.
3. **Given** a failed run, **When** the admin opens it, **Then** the failed stage is highlighted with
   its error summary and the stages after it are shown as not run.
4. **Given** a value flagged in Validate, **When** the admin selects it, **Then** they see the value,
   the cited source location (page/table/sheet/row), the cited text, and why it was flagged.
5. **Given** any log or detail view, **When** it would contain a key, token, or secret, **Then** that
   content is shown redacted.

---

### User Story 3 - Review and approve draft values (Priority: P1)

For a run that reached Review, the admin goes through the proposed values. Each value shows its
evidence (source location and excerpt) and validation flags. The admin accepts, rejects, or marks
each value unknown, with an optional note, then submits the decision. Once required decisions are
recorded, the admin publishes a release. Every decision records who made it, whether human or AI,
and what was checked.

**Why this priority**: Approval is the gate before any value reaches a release (Constitution
Principle III); doing it in a console instead of raw API calls is a primary goal.

**Independent Test**: Take a run in Review, record decisions on every value, publish, and see the
release listed with the decisions and approver recorded.

**Acceptance Scenarios**:

1. **Given** a run in Review, **When** the admin opens it, **Then** every proposed value is listed
   with evidence, flags, and decision state.
2. **Given** a value, **When** the admin accepts, rejects, or marks it unknown, **Then** the decision
   is recorded with approver identity, approver type (human), time, and note.
3. **Given** undecided values remain, **When** the admin tries to publish, **Then** publishing is
   refused and the undecided values are listed.
4. **Given** all required decisions recorded and release checks passing, **When** the admin
   publishes, **Then** a new immutable release is created and shown with its decisions.
5. **Given** a decision made by a delegated AI approver, **When** the admin views it, **Then** it is
   shown labeled as AI with the checks it listed, and the admin can override it only by publishing a
   new release.

---

### User Story 4 - Act on a stage: retry, cancel, rerun (Priority: P2)

From the pipeline view the admin can cancel a queued or running run, retry a failed run, or start a
new run for the same document with different settings. Each action is recorded and the new or
updated run appears in the pipeline view.

**Why this priority**: Makes the pipeline interactive rather than read-only; depends on Stories 1–2.

**Independent Test**: Cancel a queued run, retry a failed run, and rerun a finished run with another
prompt version; confirm each action's outcome and its audit entry.

**Acceptance Scenarios**:

1. **Given** a queued or running run, **When** the admin cancels it, **Then** it stops, shows
   cancelled, and no draft from it can enter Review.
2. **Given** a failed run, **When** the admin retries it, **Then** a new run starts for the same
   document and settings, linked to the failed one.
3. **Given** any run, **When** the admin reruns with different allowed settings, **Then** a new run
   starts with those settings and both runs can be compared side by side by value.
4. **Given** a published release, **When** the admin views its source run, **Then** no action can
   change the release.

---

### User Story 5 - Configure extraction settings (Priority: P3)

The admin views and changes pipeline settings: default model, default prompt version (chosen from
available versions), OCR on or off, and maximum runs in parallel. Each change records who, when, and
the old and new value; changes apply to runs started afterwards only.

**Why this priority**: Useful for tuning but defaults already work; lowest risk to defer.

**Independent Test**: Change the default prompt version, start a run, confirm it uses the new value,
and see the change in the settings history.

**Acceptance Scenarios**:

1. **Given** a signed-in admin, **When** they change a setting, **Then** the change is saved with
   who, when, old and new value, and shown in the settings history.
2. **Given** a changed setting, **When** a run already in progress continues, **Then** it keeps the
   settings it started with.
3. **Given** a setting value outside allowed options, **When** the admin saves, **Then** it is
   refused with the allowed options shown.

### Edge Cases

- Worker is down or not picking up runs: queued runs show how long they have waited, and the console
  shows the worker as unavailable.
- Admin session expires mid-review: recorded decisions are kept; unsaved note text is not lost
  silently (the admin is warned before it is discarded).
- Two admins decide the same value at the same time: the second sees the conflict and the current
  decision, not a silent overwrite.
- Very long logs or large LLM outputs: shown paged or truncated with a way to load the rest.
- Source document whose license status is not cleared: it can be processed and reviewed, but
  publishing shows the license warning.
- Run contains no extractable values: reaches Review empty, and the console says so.
- Non-admin or unauthenticated visitor: no console page or action is available.

## Requirements *(mandatory)*

### Functional Requirements

**Access**

- **FR-001**: Only signed-in admins MUST be able to open the console or perform any console action;
  each admin MUST have their own identity so actions are attributable.
- **FR-002**: Every console action MUST go through the same service rules as any other client; the
  console MUST NOT bypass validation, approval, or publication checks.

**Documents and runs**

- **FR-003**: Admins MUST be able to upload supported source documents with required metadata and
  see refusals for unsupported type, oversize, or missing metadata.
- **FR-004**: The system MUST detect duplicate documents by content and point to the existing one.
- **FR-005**: Admins MUST be able to list documents and runs, filter runs by status, and start a run
  for a document.

**Pipeline visibility**

- **FR-006**: For each run the system MUST keep, per stage: status, start/end time, log lines, and
  stage details; for the Extract stage: model, prompt version, input sent, output received.
- **FR-007**: The console MUST show a run's stages as an ordered flow and update status and logs
  while the run progresses, without manual refresh.
- **FR-008**: The console MUST show failure location and error summary for failed runs.
- **FR-009**: Logs, inputs, and outputs shown MUST have keys, tokens, and secrets redacted.
- **FR-010**: Run and stage history MUST remain viewable after the run ends, including for runs whose
  drafts were rejected or cancelled.

**Interaction**

- **FR-011**: Admins MUST be able to cancel queued or running runs, retry failed runs, and start a new
  run for the same document with different allowed settings.
- **FR-012**: Admins MUST be able to compare values between two runs of the same document.

**Review and approval**

- **FR-013**: For runs in Review, the console MUST list each proposed value with evidence (source
  location and excerpt) and validation flags.
- **FR-014**: Admins MUST be able to accept, reject, or mark unknown each value with an optional note;
  admins MUST NOT type replacement values (corrections come from a new run or new evidence).
- **FR-015**: Each decision MUST record approver identity, approver type (human or AI), time, note,
  and what was checked.
- **FR-016**: Publishing MUST be refused while any required value is undecided or release checks
  fail, and MUST create a new immutable release when allowed.
- **FR-017**: Concurrent decisions on the same value MUST be detected and shown, never silently
  overwritten.

**Configuration and audit**

- **FR-018**: Admins MUST be able to view and change default model, default prompt version, OCR on/off,
  and maximum parallel runs, choosing only from allowed values.
- **FR-019**: Setting changes MUST record who, when, old and new value, and apply only to runs started
  afterwards.
- **FR-020**: Every console action (upload, start, cancel, retry, rerun, decision, publish, setting
  change) MUST appear in an audit history with who and when.

### Key Entities

- **Admin**: a person allowed to use the console; has an identity used in decisions and audit.
- **Source document**: uploaded file plus metadata (publisher, title, version, license status) and
  content checksum.
- **Extraction run**: one processing of a document with fixed settings; has a status and links to its
  retried/rerun predecessor.
- **Stage record**: one stage of one run: status, times, log lines, details (for Extract: model,
  prompt version, input, output).
- **Proposed value**: a value from a run with evidence and validation flags.
- **Review decision**: accept/reject/unknown on a proposed value with approver, approver type, note,
  checks, time.
- **Release**: immutable published set of approved values.
- **Pipeline setting**: named setting with current value and change history.
- **Audit entry**: who did what, when, on which object.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin can go from upload to a queued run in under 2 minutes without using scripts or
  raw API calls.
- **SC-002**: Stage status changes and new log lines appear in the console within 5 seconds of
  happening.
- **SC-003**: For 100% of failed runs, the admin can identify the failed stage and its error from the
  console alone.
- **SC-004**: An admin can review and decide a 50-value draft in under 20 minutes.
- **SC-005**: 100% of decisions, publications, and setting changes are attributable to a named admin
  or labeled AI approver.
- **SC-006**: 0 secrets, keys, or tokens appear in any console view.
- **SC-007**: 0 releases can be published with undecided values.

## Assumptions

- One admin role for now; all admins can do everything in the console. Finer roles (viewer,
  reviewer, publisher) are out of scope until needed.
- Admins sign in with individual accounts using a standard method chosen in planning; the current
  shared internal token is not enough because decisions must name the approver.
- The console is for operators on desktop browsers; mobile layout is out of scope.
- Supported documents are the types the worker already accepts (PDF, spreadsheets) within the
  existing upload size limit.
- Stages are the ones listed above, matching the current worker flow; new stages appear in the flow
  when the worker adds them.
- "Interaction" means cancel, retry, rerun with different settings, and review decisions; editing
  prompts, editing values by hand, or chatting with the LLM from the console is out of scope
  (Constitution Principles III and IV).
- Allowed models and prompt versions are those already configured for the worker; adding new ones
  is done outside the console.
- Stage logs and LLM inputs/outputs are kept as long as their run is kept; retention policy follows
  existing run retention.
- The delegated AI approver keeps its existing path; the console only displays its decisions.
- Public API sandbox (spec 002) is out of scope here.
