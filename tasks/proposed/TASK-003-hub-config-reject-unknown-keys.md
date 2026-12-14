# TASK-003: Reject unknown keys in the hub config

Owner role: Implementer
Assigned agent:
Proposed by: Claude (from the TASK-002 QA review, recommendation r1)
Proposed date: 2026-12-11
Approved by:
Approved date:
Related contracts: CONTRACT-002 (needs amendment)
Related ADRs: ADR-002
Dependencies: TASK-002 accepted.

## Desired outcome

An unrecognized key anywhere in the `hub` section of `checks.json` stops the
hub at startup with a clear error naming the field path. In particular, a
leftover `warnMs`/`errorMs`-style key fails loudly instead of being silently
ignored, which an operator could mistake for a working threshold.

## Context

`src/hub/config.js` only checks the keys it knows, and ignores everything
else. Per ADR-002 the hub must not hold warning or error thresholds, but
today `"warnMs": 80` on a spoke is accepted without comment. The TASK-002
QA review flagged this as misleading (r1).

## Scope

### Included

- Reject unknown keys on `hub`, `hub.baseline`, each baseline target, each
  spoke, each gateway and each target, using the existing
  `<field path>: <rule>` error style.
- Where the key looks like a threshold (`warn*`, `error*`, `*Ms` limits),
  say so in the message and point to ADR-002.
- Amend CONTRACT-002's validation rules (human review of the amendment).

### Excluded

- Strict-key checking for `checks` and `connectionTests` (existing sections).

## Plan

1. Propose the contract amendment wording; human approves.
2. Add an allowed-keys list per object in `src/hub/config.js`.
3. Update `checks.example.json` only if it contains anything that would now
   be rejected.

## Acceptance criteria

- [ ] An unknown key at every hub level exits non-zero before connecting,
      naming the full field path.
- [ ] A threshold-like key gives a message that references ADR-002.
- [ ] All currently valid hub configs, including `checks.example.json`,
      still start.

## Validation requirements

Invalid-config cases for each object level, plus a rerun of the TASK-002
valid configs.

## Risks and assumptions

- Stricter checking can break a config with a harmless typo or comment-like
  key (for example `"_note"`). Decide whether `_`-prefixed keys are allowed
  as comments.

## Blocker

None.

## Implementation handoff

Not started.

## Review

Not reviewed.
