# Spec 004: console upload-and-start, calculation test form

Builds on spec 003 (admin console). Same service rules as any client (003 FR-002): the console adds no pipeline or calculation logic.

## A. Upload and start in one action (Sources page)

- FR-A1 Pick a file, fill the existing register-source fields, optionally choose model / prompt version (allow-lists from `GET /internal/settings`), tick "Start extraction right after upload" (default on).
- FR-A2 Console chains the existing calls: `POST /internal/sources` (size/type/content checks, stored in object storage) then `POST /internal/extractions`. No new endpoint.
- FR-A3 Progress: Uploading file, Stored in S3, Run started, then a link to the live run/stage view. A failed step is marked and the API error envelope is shown.
- FR-A4 With the box ticked only pdf/xlsx are accepted (worker parses those); unticked, any type the register-source flow accepts.
- FR-A5 Same bytes uploaded twice reuse the existing source; a run is still started.

## B. Calculation test page (`/calculate`)

- FR-B1 Lists every methodology: registry (`GET /v1/methodologies` data) plus providers (TIM). Selector, and a release selector for registry methodologies.
- FR-B2 Form fields are driven by `input_fields` descriptors derived from the release `inputs` (required/optional), the request contract (`FlightLegSchema` enums) and calculator/provider-declared option lists. Unsupported inputs are hidden, required ones marked. New methodologies appear without console changes.
- FR-B3 `GET /v1/methodologies` release summaries gain optional `input_fields` (contract `InputFieldSchema`).
- FR-B4 Origin/destination: debounced typeahead over stored airports, ARIA combobox, keyboard (arrows, Enter, Escape), shows code, name, region/country; selecting stores the code.
- FR-B5 Add/remove items and legs. Submit calls `POST /internal/console/calculations`, a thin facade over `CalculationsService.calculate` (the service behind `/v1/calculations`), under the admin session. Result equals the `/v1` result (parity test).
- FR-B6 Result: total and aggregation status, per-item status (failed/unsupported/unavailable visible with error code), methodology/release/implementation version, emissions and boundary, warnings/assumptions, collapsible factor/source/step audit, request JSON and curl, API error envelope on rejection.
- FR-B7 Console facade endpoints (`/internal/console/{methodologies,airports/search,calculations}`) use `InternalAccessGuard`; records are stored under client id `admin-console`.

## Out of scope
Per-item methodology mix in one request, saving tests, new activity types.
