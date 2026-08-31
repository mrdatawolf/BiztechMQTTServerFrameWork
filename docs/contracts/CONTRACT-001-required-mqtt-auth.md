# CONTRACT-001: Required MQTT Username/Password Authentication

Status: Proposed
Approved by:
Approved date:
Related tasks: TASK-001

## Purpose

Ensure the framework never connects to the MQTT broker without
authenticating, by making username/password configuration mandatory instead
of optional.

## Scope

### Included

- Configuration loading/validation in `src/config.js`
- Startup failure behavior when credentials are missing
- `.env.example` documentation of the now-required variables
- Operator-facing documentation of the rollout requirement

### Excluded

- Transport encryption (TLS) for the broker connection — deferred, see
  ADR-001 Follow-up work; the connection remains plaintext after this
  change
- Broker-side configuration (disabling anonymous access, creating/managing
  broker user accounts) — an operational dependency, not a code change in
  this repository (see Blocker in TASK-001)
- Mutual TLS / per-device client certificates — not applicable, out of
  scope
- The unrelated `tcp`/`icmp`/`file_mtime`/`db_currency` checks in
  `checks.json` — not the MQTT broker connection

## Actors

- The framework process (MQTT client / publisher)
- The MQTT broker

## Inputs and outputs

**Inputs (environment variables):**
- `MQTT_USERNAME` — existing, becomes required (non-empty)
- `MQTT_PASSWORD` — existing, becomes required (non-empty)
- `MQTT_HOST`, `MQTT_PORT` — existing, unchanged

**Outputs:** An authenticated MQTT connection to the broker. Publish
behavior — topics, payload shape, QoS/retain flags — is unchanged.

## Preconditions

- `checks.json` exists and validates (unchanged from current behavior)
- `MQTT_USERNAME` and `MQTT_PASSWORD` are set to non-empty values
- The broker has a matching user account for the configured credentials

## Required behavior

- On startup, if `MQTT_USERNAME` or `MQTT_PASSWORD` is missing or empty,
  the framework MUST fail fast with a clear, actionable error — before
  attempting to connect — consistent with the existing fail-fast pattern
  for a missing `checks.json` (`src/config.js:38`).
- When both are present, the framework MUST pass them to the broker
  connection exactly as it does today (no behavior change to the
  connect-time credential handling itself).

## Postconditions and invariants

- No code path connects to the broker without both `MQTT_USERNAME` and
  `MQTT_PASSWORD` set.
- All existing publish behavior (topics, payload shape, retain/QoS) is
  unchanged.
- This contract makes no claim about encryption; the connection remains
  plaintext (see ADR-001 Follow-up work).

## Failure behavior

- Missing/empty `MQTT_USERNAME` or `MQTT_PASSWORD`: fail fast at startup,
  process exits non-zero, error names the missing setting.
- Broker rejects the credentials (e.g. wrong password, account disabled):
  surfaced through the existing connection-failure path (30s connect
  timeout / `error` event in `src/publisher.js`) — no new special-casing
  required.
- No silent connection without credentials under any failure condition.

## Interfaces

- `.env`/`.env.example`: `MQTT_USERNAME` and `MQTT_PASSWORD` documented as
  required, no longer shown with blank defaults implying optional.
- No changes to MQTT topic structure, payload schemas, or the
  `checks.json` format.

## UX expectations

Not applicable — no user interface.

## Validation requirements

- Startup fails fast with a clear error when either credential is unset.
- Startup succeeds and connects normally when both are set and valid
  against a broker configured with a matching account.
- Confirm no remaining code path can connect without both credentials set.

## Open questions

- Whether the broker currently permits anonymous connections is unknown as
  of this contract. Client-side enforcement here does not, by itself,
  close that gap — confirming/disabling broker anonymous access is
  tracked as an operational blocker in TASK-001.
