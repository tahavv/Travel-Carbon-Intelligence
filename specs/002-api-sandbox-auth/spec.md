# Feature Specification: API Sandbox Access Control

**Feature Branch**: `002-api-sandbox-auth`

**Created**: 2027-01-01

**Status**: Draft

**Input**: User description: "API sandbox: authenticated locked Scalar in prod, dev-only persisted token"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Try the public API safely in production (Priority: P1)

An API customer opens the interactive API reference on the production service, reads the public
endpoints, enters their own API key, and sends real requests to try them. They cannot point the
reference at another server, cannot see internal extraction/approval endpoints, and their key is
not stored by the page after they leave.

**Why this priority**: Opening the reference in production is the reason for this feature; doing it
without these limits would expose an unauthenticated or misconfigurable entry point (Constitution
Principle VIII).

**Independent Test**: Start the service in production mode, open the reference, confirm requests
without a key are refused, requests with a valid key succeed, internal endpoints are absent, the
target server cannot be changed, and after a page reload the key field is empty.

**Acceptance Scenarios**:

1. **Given** production mode, **When** a visitor opens the API reference, **Then** it lists only
   public endpoints and shows no internal extraction, approval, source, release, or metrics
   endpoints.
2. **Given** production mode and no API key entered, **When** the visitor sends a request from the
   reference, **Then** the service refuses it with the standard authentication error.
3. **Given** production mode and a valid customer API key entered, **When** the visitor sends a
   calculation request, **Then** it is processed exactly like the same request made outside the
   reference (same authentication, rate limit, and recorded result).
4. **Given** production mode, **When** the visitor looks for a way to change the target server or
   page configuration, **Then** none is offered; the only target is the production service itself.
5. **Given** production mode and a key entered earlier, **When** the visitor reloads or reopens the
   page, **Then** the key is not prefilled.

---

### User Story 2 - Authenticate once while developing (Priority: P2)

A developer running the service locally sets their API key and internal token once in their local,
uncommitted environment file. Every time they open the reference, both credentials are already
filled in, and values they type stay filled across page reloads, so they can call public and
internal endpoints without re-entering anything.

**Why this priority**: Removes repeated manual setup that slows daily testing; lower priority than
production safety because it only affects developers.

**Independent Test**: Set the credentials in the local environment, start the service in
development mode, open the reference, and call one public and one internal endpoint without typing
any credential; reload and repeat.

**Acceptance Scenarios**:

1. **Given** development mode with credentials set in the local environment, **When** the developer
   opens the reference, **Then** the API key and internal token are already filled in.
2. **Given** development mode, **When** the developer types a credential and reloads the page,
   **Then** the typed credential is still filled in.
3. **Given** development mode with no credentials set, **When** the developer opens the reference,
   **Then** it works as today with empty credential fields.
4. **Given** development mode, **When** the developer opens the reference, **Then** internal
   endpoints are listed alongside public ones, as today.

---

### User Story 3 - Unsafe configuration refused at startup (Priority: P3)

An operator deploying to production accidentally leaves development credential conveniences
enabled. The service refuses to start and names the offending setting (never its value).

**Why this priority**: Safety net that makes Stories 1 and 2 impossible to mix up; cheap once the
others exist.

**Independent Test**: Start in production mode with a development credential setting present and
confirm startup fails with a message naming the setting.

**Acceptance Scenarios**:

1. **Given** production mode with a development credential prefill setting present, **When** the
   service starts, **Then** startup fails and the error names the setting without echoing its
   value.
2. **Given** production mode with the reference disabled by the operator, **When** anyone requests
   the reference or the machine-readable API description, **Then** it is not found.

### Edge Cases

- Revoked or expired customer key used in the production reference: refused with the standard
  authentication error, like any other client.
- Visitor sends a request to an internal path by hand from the reference in production: refused
  exactly as outside the reference; the reference grants no extra access.
- Visitor exceeds the rate limit from the reference: receives the standard rate-limit response.
- Production machine-readable API description fetched directly: contains only public endpoints,
  matching the reference.
- Development credential setting present but empty: treated as not set (no prefill, no startup
  failure in production).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST allow the operator to enable or disable the interactive API reference
  in production; it MUST be disabled unless explicitly enabled.
- **FR-002**: When enabled in production, the reference and the machine-readable API description it
  serves MUST include only public endpoints and MUST exclude every internal endpoint.
- **FR-003**: Requests sent from the production reference MUST go through the same authentication,
  rate limiting, validation, and result recording as any other client request; the reference MUST
  NOT grant, embed, or imply any credential.
- **FR-004**: The production reference MUST target only the service it is served from and MUST NOT
  offer changing the target server, loading another API description, or other page customization.
- **FR-005**: The production reference MUST NOT keep credentials between page loads and MUST NOT
  prefill any credential.
- **FR-006**: In development, the reference MUST prefill the API key and internal token from the
  developer's local environment when set, and MUST keep credentials the developer types across page
  reloads in the same browser.
- **FR-007**: In development, the reference MUST continue to list public and internal endpoints.
- **FR-008**: The service MUST refuse to start in production when any development credential
  prefill setting is present and non-empty, naming the setting and never its value.
- **FR-009**: Credential values MUST NOT appear in source control, logs, or error messages.

### Key Entities

- **API reference mode**: production (locked, public endpoints only, no stored credentials) or
  development (full, prefilled and remembered credentials); determined by the service's runtime
  environment plus the operator's enable switch.
- **Development credentials**: the developer's API key and internal token, held only in their
  local uncommitted environment file.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In production, 100% of requests sent from the reference without a valid key are
  refused, and 0 internal endpoints are listed.
- **SC-002**: In development, a developer can call a public and an internal endpoint from the
  reference with zero credential typing after one-time setup.
- **SC-003**: In production, after a page reload, 0 credentials are present in the reference.
- **SC-004**: 100% of production startups with a development credential setting present fail
  before accepting traffic.

## Assumptions

- Viewing the production reference (reading endpoint docs) needs no login; only sending requests
  needs a key. Public API docs are normally public, and this keeps the reference useful to
  prospects.
- Production "sandbox" calls use the caller's own real customer key against real production
  behavior; there is no separate sandbox dataset or special sandbox key type. Existing key issuance
  is reused.
- The existing rate limit for the caller's key applies unchanged; no separate sandbox limit.
- "Development" means any runtime environment that is not production.
- Internal endpoints are those already protected by the internal token (sources, extractions,
  releases, approvals, metrics).
- Admin console and pipeline visibility are separate features and out of scope here.
