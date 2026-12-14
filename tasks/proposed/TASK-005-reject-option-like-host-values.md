# TASK-005: Reject host values that could be read as ping options

Owner role: Implementer
Assigned agent:
Proposed by: Claude (from the TASK-002 QA review, recommendation r3)
Proposed date: 2026-12-11
Approved by:
Approved date:
Related contracts: CONTRACT-002 (needs amendment)
Related ADRs: 
Dependencies: None.

## Desired outcome

A `host` value starting with `-` (or containing whitespace or control
characters) is rejected at startup, so it can never reach the system `ping`
command as an option.

## Context

ICMP probes pass `host` to the system `ping` command. The `ping` library
uses `spawn` without a shell, so there is no shell injection, but a `host`
such as `-f` would be read by `ping` as an option. `checks.json` is trusted
configuration, so the risk is low. The TASK-002 QA review flagged it (r3).
The existing `icmp` check and `connectionTests` share the same path.

## Scope

### Included

- Hub config: reject `host` values starting with `-` or containing
  whitespace or control characters, naming the field path. Amend
  CONTRACT-002's `host` rule.
- Existing `icmp` checks and `connectionTests`: apply the same check in
  `src/config.js`. This tightens existing validation, so the human should
  confirm it is in scope.

### Excluded

- Full hostname/IP format validation.

## Plan

1. Add a shared `host` validator.
2. Use it in the hub config and, if confirmed, the existing check and
   connection-test validation.
3. Propose the contract amendment wording; human approves.

## Acceptance criteria

- [ ] `"host": "-f"` (and similar) exits non-zero before connecting, naming
      the field path.
- [ ] Normal hostnames, IPv4 and IPv6 addresses are still accepted.

## Validation requirements

Invalid-config cases for each affected section, plus a rerun of the existing
valid configs.

## Risks and assumptions

- Applying the check to existing sections could stop a site that somehow
  uses an odd host value. That is unlikely, but check field configs before
  deploying.

## Blocker

None.

## Implementation handoff

Not started.

## Review

Not reviewed.
