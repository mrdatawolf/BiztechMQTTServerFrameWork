# TASK-002: Hub/spoke reachability and latency monitoring

Owner role: Implementer
Assigned agent:
Proposed by: Claude (planning session with the human)
Proposed date: 2026-12-11
Approved by: Patrick
Approved date: 2026-12-11
Related contracts: CONTRACT-002 (proposed)
Related ADRs: ADR-002
Dependencies: CONTRACT-002 approved before implementation. TASK-001
(required MQTT auth) is recommended before a hub is deployed, but does not
block this task.

## Desired outcome

One framework instance can run as a **hub**. Every minute it probes servers
at about ten **spokes**, mostly through VPN tunnels and sometimes directly
over the internet. It publishes raw reachability and latency for each probe
to the MQTT broker.

It also probes a small set of public internet IPs (the **baseline**). If
spoke probes fail, consumers can then tell whether the hub's own internet
connection is the problem or the paths to the spokes are.

The hub's existing heartbeat is the liveness signal. The broker is on the
internet, so if the hub or its internet goes down, the heartbeat stops
arriving.

Per ADR-002, the hub publishes raw values only. Warning and error latency
limits are not part of the hub.

## Context

The framework already has most of the pieces:

- `src/checks/ping.js`: `icmp` and `tcp` probes returning `available`,
  `latencyMs` and `packetLoss`. The `ping` library also returns min, max and
  standard deviation, which are discarded today.
- `src/connectionStats.js`: consecutive failures and successes, rolling
  packet loss, and up/down transitions per hour.
- `src/heartbeat.js`: a per-instance heartbeat on
  `<projectId>/<systemId>/heartbeat`.
- `src/scheduler.js`: whole-minute cron scheduling. One minute is the
  agreed probe interval, so no scheduler change is needed.

`MQTTPingTrackerAPI` (separate repo) subscribes to `connections/#` and
`+/+/heartbeat`. The dashboard is **not** to change as part of this work.

## Decisions from the planning session (2026-12-11)

1. The hub publishes raw values only. Warning and error limits will belong
   to a future frontend-facing process (ADR-002).
2. The broker is on the internet. Absence of the heartbeat is the signal
   that the hub or its internet is down.
3. Probe interval: 1 minute.
4. Most spokes are reached through VPN tunnels. A few non-tunnel IPs may also
   need tracking, so each target records its path (`vpn` or `direct`).
5. The dashboard (`MQTTPingTrackerAPI`) is not touched.
6. Scale: about ten spokes.
7. The hub registers an MQTT last-will message, in addition to the
   heartbeat (follow-up, 2026-12-11).
8. Baseline targets are `1.1.1.1` and `8.8.8.8`. The hub's internet counts
   as up when at least one of them responds (follow-up, 2026-12-11).
9. Probing is one way only: the hub probes the spokes, and spokes run no
   tests. Each spoke may name one special **gateway** target, its router or
   firewall, which is optional but strongly recommended (follow-up,
   2026-12-11).

## Scope

### Included

- A `hub` section in `checks.json` defining:
  - **baseline**: public internet targets, defaulting to `1.1.1.1` and
    `8.8.8.8`, so one provider's problem doesn't look like the hub's
    internet being down.
  - **spokes**: each with an `id`, a `label`, an optional **`gateway`**,
    and one or more **targets** (the servers). The gateway and each target
    have an `id`, a probe `type` (`icmp`, or `tcp` where ICMP is blocked),
    `host` (and `port` for tcp), and a `path` (`vpn` or `direct`).
  - **gateway**: at most one per spoke. It is the spoke's router or firewall,
    using its inside-tunnel address for VPN spokes. It is optional but
    strongly recommended. A spoke with a `vpn` target and no gateway logs a
    startup **warning**, not an error. The hub still starts.
- Config validation for the `hub` section, following the existing
  fail-fast pattern in `src/config.js`. A hub-only deployment must be valid,
  so the rule that `checks` must be non-empty becomes "at least one of
  `checks`, `connectionTests` or `hub` is configured".
- Richer raw latency from ICMP probes: `latencyMinMs`, `latencyMaxMs`,
  `latencyAvgMs` and `latencyStdDevMs` (jitter), plus `packetLoss`. TCP
  probes report the single connect time. This is additive, and existing
  `icmp`/`tcp` fields stay unchanged.
- Each spoke-target and baseline result is recorded in the local SQLite
  history and published retained at QoS 1, with the existing
  `connectionStats` fields.
- Each spoke-target result carries the **baseline snapshot from the same
  run**: whether at least one baseline target responded (the agreed rule for
  "hub internet up"), and when it was checked. Consumers can then relate a
  spoke failure to the hub's internet without joining messages themselves.
- Each spoke **server** result also carries that spoke's **gateway snapshot
  from the same run** (whether the gateway responded, and when), when a
  gateway is configured. Consumers can then tell "server down" from "tunnel
  or spoke internet down" from one message.
- An **MQTT last-will message**, registered when connecting, so the broker
  publishes the hub as offline as soon as its connection drops. The hub
  publishes an online state after connecting. Topic and payload are set by
  CONTRACT-002. This adds to the heartbeat and does not replace it.
- The heartbeat includes a hub inventory (baseline targets, spokes and their
  targets) so consumers know what to expect, in the same way it already lists
  `checks` and `connectionTests`.
- Hub topics in their own namespace under `<projectId>/<systemId>/hub/...`
  (exact form set by CONTRACT-002). They must **not** fall under
  `connections/#`, so the dashboard is unaffected.
- `checks.example.json` and `.env.example` updated with a hub example, and
  `docs/ARCHITECTURE.md` updated once the work is accepted.

### Excluded

- Warning and error latency limits, and any evaluation of them (ADR-002;
  future task).
- Any change to `MQTTPingTrackerAPI` or another frontend.
- Holding results while the broker is unreachable and sending them later.
  Results are still written to local SQLite.
- Probe intervals under one minute.
- Probing from spokes back to the hub (one direction only).
- Pruning old history from SQLite (see Risks).

## Plan

1. Draft CONTRACT-002 (contract architect): `hub` config schema, topic
   names, payload fields and units, the baseline snapshot field, heartbeat
   additions, and behavior when a probe errors (for example when ICMP is not
   permitted). The human approves it.
2. Extend the `icmp` probe to keep min, max, average and standard deviation
   from the `ping` library. This is additive.
3. Add `hub` config loading and validation.
4. Add a hub runner. On each one-minute tick it probes the baseline targets
   and all spoke targets at the same time. It then records and publishes each
   result. Every spoke result gets that tick's baseline snapshot, and every
   server result also gets its spoke's gateway snapshot.
5. Add publisher functions for the hub topics, and add the hub inventory to
   the heartbeat.
6. Update the example configs and the startup console summary.

## Acceptance criteria

- [ ] A `checks.json` with only a `hub` section starts and runs.
- [ ] Invalid hub config (missing ids, duplicate ids, missing host or port,
      unknown `type` or `path`) fails at startup with a clear message.
- [ ] Every minute, each baseline target and each spoke target produces one
      result that is recorded in SQLite and published retained to its hub
      topic as specified in CONTRACT-002.
- [ ] ICMP results include min, max, average and standard deviation latency
      and packet loss. Unreachable targets publish `available: false` with
      null latency, not an error crash.
- [ ] Each spoke-target result includes that tick's baseline snapshot, which
      reports the hub's internet as up when at least one baseline target
      responded.
- [ ] When a spoke has a gateway, each of its server results includes that
      tick's gateway snapshot. A spoke with a `vpn` target and no gateway
      starts with a clear warning, not an error.
- [ ] When the hub's broker connection drops without a clean disconnect, the
      broker publishes the last-will offline message. After reconnecting, the
      hub publishes its online state again.
- [ ] No warning or error limit appears anywhere in hub config or payloads.
- [ ] No hub message is published under `connections/#`. Existing `checks`
      and `connectionTests` behavior and payloads are unchanged.
- [ ] The heartbeat includes the hub inventory, and existing heartbeat
      fields are unchanged.

## Validation requirements

- Run against a local broker with a hub config of at least two spokes
  (one `vpn`, one `direct`) and two baseline targets. Subscribe to `#` and
  confirm topics and payloads match CONTRACT-002.
- Point one spoke target at an unreachable IP and confirm the failure is
  published cleanly.
- Block outbound internet (or point the baseline at unreachable IPs) and
  confirm the spoke results carry a failing baseline snapshot.
- Confirm a config without `hub` behaves exactly as before.

## Risks and assumptions

- **Timing:** all targets are probed at the same time on each tick. With
  about ten spokes this is light, and it keeps the baseline snapshot from the
  same moment as the spoke probes.
- **ICMP permissions:** ICMP needs `CAP_NET_RAW` or a setuid `ping` on the
  hub. TCP is the fallback for tunnels that drop ICMP.
- **History growth:** about 25 rows per minute, roughly 13 million per year,
  in unbounded SQLite. A retention task is recommended soon after this one.
- **Heartbeat consumers:** `MQTTPingTrackerAPI` reads heartbeats. Adding a
  field should be harmless, but this should be confirmed against its parser.

### Open questions for the human

None. All planning questions were resolved on 2026-12-11.

## Blocker

None.

## Implementation handoff

Not started.

## Review

Not reviewed.

