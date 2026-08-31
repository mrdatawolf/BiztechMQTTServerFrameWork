# ADR-001: Require MQTT username/password authentication

Status: Proposed
Date: 2026-08-31
Decision owners: operations@trustbiztech.com
Related tasks and contracts: CONTRACT-001, TASK-001

## Context

The framework already supports MQTT username/password authentication —
`src/config.js` reads `MQTT_USERNAME`/`MQTT_PASSWORD` and `src/publisher.js`
passes them to `mqtt.connect()` — but both are optional. A field site with
blank credentials simply connects without authenticating, if the broker
permits it. There is no enforcement, client- or broker-side, that every
connection is authenticated.

This is being pursued as a first, smaller step. Transport encryption (TLS)
for the broker connection was also discussed and is a real gap (the
connection is plaintext today), but is being deferred to a later, separate
decision so this step stays small and low-risk.

## Decision

Require MQTT username/password authentication for every connection from
this framework to the broker. `MQTT_USERNAME` and `MQTT_PASSWORD` become
mandatory configuration — the framework fails fast at startup if either is
missing, rather than silently connecting without them.

This is a client-side enforcement change. It assumes the broker itself is
configured to require authentication (no anonymous access). Confirming and,
if needed, hardening that on the broker is an operational dependency
tracked as this task's blocker, not a code change in this repository.

Rollout follows the same hard-cutover approach as previously discussed for
TLS: coordinated across all field locations, since any site currently
running without credentials will fail to start once this ships, and any
site whose credentials don't match a broker account will likewise fail.

## Alternatives considered

- **Warn but allow anonymous connection.** Rejected — a soft warning doesn't
  achieve "required"; the goal is to eliminate the unauthenticated path
  entirely, matching how `checks.json`'s absence is already a hard failure
  rather than a warning.
- **Do TLS and auth together.** Rejected per this conversation — auth-only
  is a smaller, faster, lower-risk first step; TLS remains a real gap to
  revisit in a follow-up ADR once this is stable.

## Consequences

### Benefits

- Removes the possibility of a field instance silently operating without
  authentication.
- Small, contained change — no new dependencies, no certificate
  management, easy to validate.

### Costs and risks

- Any currently-deployed site without credentials configured will fail to
  start the moment this ships — coordinated rollout is required.
- This does not encrypt the connection. Credentials and telemetry still
  transit in plaintext; a network observer could still capture the
  password. This ADR does not close that gap — see Follow-up work.
- Client-side enforcement alone doesn't prevent anonymous access if the
  broker itself still permits it; broker-side enforcement must be confirmed
  as part of rollout.

## Follow-up work

Revisit TLS for the MQTT broker connection as a separate, later decision
(a future ADR) once auth-required is stable and rolled out. The earlier
TLS discussion (server-only TLS, verify broker cert via CA, no mutual TLS,
hard-cutover rollout) remains the working direction whenever that phase is
picked up.
