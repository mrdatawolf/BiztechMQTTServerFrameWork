# TASK-006: Fix existing icmp checks always sending one ping

Owner role: Implementer
Assigned agent:
Proposed by: Claude (from the TASK-002 QA review, recommendation r4)
Proposed date: 2026-12-11
Approved by:
Approved date:
Related contracts: 
Related ADRs: 
Dependencies: None. Coordinate with MQTTPingTrackerAPI consumers before deploying.

## Desired outcome

The existing `icmp` check type (in `checks` and `connectionTests`) sends the
configured `count` of pings, so its `latencyMs` and `packetLoss` reflect
several samples rather than one.

## Context

`src/checks/ping.js` calls the `ping` library with `{ count, timeout: 5 }`.
The library ignores `count`. The option it uses for `ping -c N` is
`min_reply` (see `node_modules/ping/lib/builder/linux.js`). So every existing
`icmp` check sends one ping, whatever `count` says, and `packetLoss` is
always 0 or 100. This was found during TASK-002 and confirmed by QA. The
hub's own `icmpProbe` already passes `min_reply`.

This is a pre-existing bug on `main`.

## Scope

### Included

- Pass `min_reply: count` in the existing `icmp` check.
- Note the behavior change in the handoff and in operator-facing docs.

### Excluded

- Adding min/max/stddev to existing `icmp` payloads (payload shape stays the
  same).
- Changes to `MQTTPingTrackerAPI`.

## Plan

1. Change the call in the existing `icmp` check.
2. Check the effect on timing. An unreachable host with `count: 4` takes
   about 8 s instead of about 5 s. That is fine at 1-minute schedules, but
   confirm nothing assumes otherwise.
3. Check that `MQTTPingTrackerAPI` handles packet loss values between 0 and
   100 (for example 25 or 50), which it has never received before.

## Acceptance criteria

- [ ] An `icmp` check with `count: 4` sends 4 pings (visible in the `ping`
      output) and reports their average latency.
- [ ] Partial loss produces intermediate `packetLoss` values.
- [ ] The payload fields are unchanged.

## Validation requirements

Run against a reachable host, an unreachable host and, if possible, a lossy
path. Compare the payloads with `main`.

## Risks and assumptions

- **Behavior change for consumers:** `MQTTPingTrackerAPI` currently sees
  `packetLoss` as only 0 or 100. Intermediate values, and possibly different
  "yellow"/"red" behavior there, need checking before rollout to field
  sites.

## Blocker

None.

## Implementation handoff

Not started.

## Review

Not reviewed.
