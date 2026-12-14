# TASK-004: More precise TCP latency measurement for hub probes

Owner role: Implementer
Assigned agent:
Proposed by: Claude (from the TASK-002 QA review, recommendation r2)
Proposed date: 2026-12-11
Approved by:
Approved date:
Related contracts: CONTRACT-002
Related ADRs: 
Dependencies: TASK-002 accepted.

## Desired outcome

Hub TCP connect times are measured with sub-millisecond precision and are
not distorted by the hub's own startup work, so they can be compared with
ICMP latency and tracked over time.

## Context

The hub's `tcpProbe` (`src/checks/ping.js`) times connects with `Date.now()`,
so results are whole milliseconds. During QA, one localhost TCP reading on
the startup tick came out at 16 ms (against 0–3 ms in isolation), because
several `ping` processes were being started at the same moment. The TASK-002
QA review flagged this (r2).

## Scope

### Included

- Time hub TCP connects with `performance.now()`, rounded to 3 decimal places
  like the ICMP figures.
- Reduce contention, for example by starting TCP probes before the ICMP
  `ping` processes in a tick, or by spreading probe starts slightly. Measure
  the effect before choosing.

### Excluded

- The existing `tcp` check's `latencyMs` (whole milliseconds today).
  Changing it alters an existing payload consumed elsewhere, and needs its
  own decision.

## Plan

1. Measure the current spread of localhost and LAN TCP readings across ticks.
2. Switch the hub TCP timer to `performance.now()`.
3. Try ordering or spreading out probe starts; keep whichever measurably
   reduces outliers without delaying the tick much.

## Acceptance criteria

- [ ] Hub TCP latency fields carry sub-millisecond precision.
- [ ] Before and after measurements are recorded in the handoff.
- [ ] Existing `tcp` check output is unchanged.
- [ ] Every probe in a tick still finishes well within the minute.

## Validation requirements

Repeated ticks against localhost and one LAN or VPN target, with before and
after statistics.

## Risks and assumptions

- Spreading out probe starts slightly changes how simultaneous the snapshots
  are. Keep the delay within a tick small (under 1 second).

## Blocker

None.

## Implementation handoff

Not started.

## Review

Not reviewed.
