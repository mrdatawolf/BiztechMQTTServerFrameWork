# TASK-001: Require MQTT username/password authentication

Owner role: Implementer
Assigned agent:
Proposed by: Jarvis (architecture/planning)
Proposed date: 2026-08-31
Approved by:
Approved date:
Related contracts: CONTRACT-001
Related ADRs: ADR-001
Dependencies: Broker should be confirmed to require authentication (no
anonymous access) before field-site cutover — see Blocker below. Not
required to begin implementation.

## Desired outcome

The framework refuses to start without MQTT credentials configured.
`MQTT_USERNAME`/`MQTT_PASSWORD` move from optional to required, with a
fail-fast startup error when either is missing. No change to how
credentials are used once present — `mqtt.connect()` already receives them
today. See CONTRACT-001 for full required/failure behavior.

## Context

`src/config.js:74-75` currently defaults `MQTT_USERNAME`/`MQTT_PASSWORD` to
`undefined` when unset, and `src/publisher.js` passes them through to
`mqtt.connect()` regardless — so a site with blank credentials just
connects without authenticating if the broker allows it. Per ADR-001, this
is being tightened as a first, smaller step; TLS remains a separate, larger
change deferred to later (see ADR-001 Follow-up work).

## Scope

### Included

- `src/config.js`: validate that `MQTT_USERNAME` and `MQTT_PASSWORD` are
  present and non-empty; fail fast (matching the existing missing-
  `checks.json` pattern at `src/config.js:38`) if either is missing.
- `.env.example`: document `MQTT_USERNAME`/`MQTT_PASSWORD` as required
  (remove the blank-default framing).
- `docs/DEVELOPMENT.md`: note the requirement and the rollout
  consideration (existing sites without credentials will fail to start).

### Excluded

- TLS/encryption of the broker connection (deferred — ADR-001).
- Broker-side configuration: creating/managing broker user accounts,
  disabling anonymous access — operational, not a code change here (see
  Blocker below).
- `src/publisher.js` connection logic itself — already passes
  username/password through correctly; no change needed there.
- Any change to `checks.json`-defined `tcp`/`icmp`/`file_mtime`/
  `db_currency` checks — unrelated to the MQTT broker connection.

## Plan

1. In `src/config.js`, after building the `mqtt` config object (or before
   returning it), validate `MQTT_USERNAME` and `MQTT_PASSWORD` are set to
   non-empty strings; throw a clear error naming the missing variable(s) if
   not, following the existing `throw new Error(...)` fail-fast style used
   for `checks.json` validation.
2. Update `.env.example` to present `MQTT_USERNAME`/`MQTT_PASSWORD` as
   required, with a comment noting the framework will not start without
   them.
3. Update `docs/DEVELOPMENT.md` with the requirement and a note for
   operators that existing field sites need credentials set before
   upgrading.
4. Validate: startup fails fast with each credential unset individually and
   both unset; startup succeeds and connects when both are set against a
   broker with a matching account.

## Acceptance criteria

- [ ] Startup fails fast with a clear error if `MQTT_USERNAME` is missing
      or empty.
- [ ] Startup fails fast with a clear error if `MQTT_PASSWORD` is missing
      or empty.
- [ ] Startup succeeds and connects normally when both are set and valid.
- [ ] `.env.example` documents both as required.
- [ ] `docs/DEVELOPMENT.md` documents the requirement and rollout note.
- [ ] No change to publish behavior (topics, payload shape, QoS/retain).

## Validation requirements

Manual validation is sufficient: run with each credential unset, then both
set, against a local broker (with and without a matching account
configured), per CONTRACT-001's Validation requirements.

## Risks and assumptions

- Assumes the broker either already requires authentication or will be
  configured to before cutover — this task only enforces credentials
  client-side; it doesn't by itself prevent anonymous access if the broker
  still allows it.
- Any field site currently running without credentials set will fail to
  start the moment this ships — rollout must confirm every site has valid
  credentials configured first.
- Does not address plaintext transport — credentials still travel
  unencrypted until the deferred TLS phase (ADR-001 Follow-up work).

## Blocker

Whether the broker currently permits anonymous connections is unconfirmed
as of 2026-08-31. Confirm broker-side auth enforcement (or disable
anonymous access) before rolling this out to field sites — otherwise
requiring credentials here doesn't close the anonymous-access gap, it only
guarantees this framework's own connections are authenticated. Resolver:
operations@trustbiztech.com.

## Implementation handoff

Not started.

## Review

Not reviewed.

## Human acceptance

Pending.
