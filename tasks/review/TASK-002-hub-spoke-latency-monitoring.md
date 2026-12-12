# TASK-002: Hub/spoke reachability and latency monitoring

Owner role: Implementer
Assigned agent: Claude (Opus 5.5, main session)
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

Task: TASK-002
Implementer: Claude (Opus 5.5, main session). Codex was requested first but its
command-line tool is not installed on this machine, so the human reassigned the work.
Date: 2026-12-11
Branch: `feature/hub-spoke-monitoring` (uncommitted)

### Changes made

- `src/hub/config.js` (new): validates and normalizes the `hub` section
  according to CONTRACT-002. It applies the defaults (`refreshMinutes` 1;
  the `cloudflare`/`google` baseline; `count` 4; `timeout` 5000;
  `label` = `id`; baseline `path` = `direct`). It fails on the first
  violation, giving the field path and the rule. It logs the warning for a
  spoke with VPN targets and no gateway.
- `src/hub/runner.js` (new): runs one tick at startup and then one every
  `refreshMinutes` on the minute boundary. All probes run at the same time.
  Results are recorded and published only after the whole tick finishes,
  with the baseline snapshot and gateway snapshot attached. A tick that is
  still running causes the next one to be skipped. History is recorded under
  the `hub:…` keys, with `connectionStats` computed for each key.
- `src/checks/ping.js`: adds `icmpProbe` and `tcpProbe`. These return
  min/max/average/standard deviation as numbers or `null`, rounded to 3
  decimal places. The existing `icmp`/`tcp` checks are unchanged.
- `src/config.js`: `checks` is now optional when `connectionTests` or `hub`
  is present, and the `hub` section is parsed into `config.hub`.
- `src/publisher.js`: adds the hub result topics, and registers the last
  will (only when a hub is configured). It publishes retained `online` on
  every connect and refreshes the will's `connectedAt` before each
  reconnect.
- `src/heartbeat.js`: adds the `hub` inventory field when a hub is
  configured. `serverStarted` now comes from one process-wide value shared
  with the status payload.
- `src/index.js`: wires in the hub runner, skips the checks scheduler when
  there are no checks, and adds the hub to the startup summary.
- `checks.example.json`: adds a `hub` example (a VPN spoke with a gateway
  and a direct spoke). The existing content is unchanged.

### Validation performed

Run against the local mosquitto broker (port 1883) and a private throwaway
mosquitto (port 18830), from a temporary folder outside the repo. The real
`.env` and `checks.json` were not touched. Node v24.16.0 was used (see
Risks).

- **Hub-only config with two spokes and the default baseline:** spoke A had
  an ICMP gateway, an open TCP target and a closed TCP target. Spoke B was
  direct, with no gateway, a TEST-NET ICMP target and an unresolvable host.
  All 7 topics matched CONTRACT-002, and every payload field was checked by
  hand.
- **Results:**
  - The baseline sent 4 pings and reported real min/max/average/jitter
    (for example 18.085/21.824/19.508/1.419 ms).
  - The closed TCP port and the TEST-NET host gave `available:false`, null
    latency and `packetLoss:100`.
  - The unresolvable host gave `packetLoss:null` and
    `error:"ping: no-such-host.invalid: Name or service not known"`.
  - Spoke B's targets had `gateway:null`.
- **Minute-boundary tick:** all 7 results had
  `tickAt:"2026-12-12T00:09:00.000Z"`. No ticks were skipped. The stats
  carried over across restarts (`consecutiveSuccesses:3`).
- **All baseline targets unreachable** (ICMP 192.0.2.1 and TCP 192.0.2.2):
  the spoke result was still published, with
  `baseline:{available:false,respondedTargets:0,totalTargets:2}`.
- **Last will:**
  - `kill -9` on the hub left a retained `offline` status, and a restart
    published `online`.
  - After a broker restart, the hub reconnected and published `online` with
    a new `connectedAt`.
  - A later `kill -9` gave `offline` with that new `connectedAt`, which
    shows the will is refreshed on reconnect.
- **Invalid config:** 28 cases, covering every rule in the input table plus
  "no sections" and "hub not an object". All exited non-zero before
  connecting, with messages like
  `hub.spokes[0].targets[0].port: required for tcp; whole number 1-65535`.
- **Warning:** a VPN spoke with no gateway printed the exact warning from the
  contract and kept running.
- **No-hub regression:** the same config, with `tcp`, `icmp` and
  `file_mtime` checks and one `connectionTest`, was run on `main` and on
  this branch. The topics and payload field sets were identical, and no
  hub output appeared.
- **History:** SQLite rows were written under `hub:baseline:<id>`,
  `hub:<spoke>:gateway` and `hub:<spoke>:target:<id>`.
- **Cleanup:** the test's retained messages were cleared from the local
  broker afterwards.

### Acceptance criteria evidence

- [x] Hub-only `checks.json` starts and runs. Verified (no `checks` key).
- [x] Invalid hub config fails at startup with a clear message. Verified
      (28 cases).
- [x] Each target produces one recorded and retained published result per
      tick. Verified on the topics and in SQLite.
- [x] ICMP reports min/max/average/standard deviation and packet loss;
      unreachable targets publish cleanly. Verified.
- [x] Each spoke result has that tick's baseline snapshot, which is up when
      at least one baseline target responds. Verified, both up and all-down.
- [x] Each server result on a spoke with a gateway has the gateway
      snapshot; a VPN spoke without a gateway gives a warning, not an
      error. Verified.
- [x] Last will on an unclean drop, and online again after reconnect.
      Verified (`kill -9`, broker restart).
- [x] No warning or error limit anywhere. Verified by code reading; no
      limit fields exist in the config schema or the payloads.
- [x] Nothing under `connections/` from the hub; existing checks and
      connection tests are unchanged. Verified by the regression run.
- [x] Heartbeat has the hub inventory; existing fields are unchanged.
      Verified.

### Assumptions and deviations

- **ICMP count fix (hub probes only):** the `ping` library ignores the
  `count` option and uses `min_reply` to set `ping -c`. The hub's
  `icmpProbe` passes `min_reply`, so it really sends `count` pings. The
  existing `icmp` check still passes `count`, so it sends one ping no matter
  what `count` is set to. That is a **pre-existing bug on `main`** and was
  left unchanged, because the contract requires existing checks to stay
  unchanged.
- **Ping errors:** system ping writes failures to stderr and the library
  reports `alive:false` without raising an error. The hub probe treats
  output lines matching "not permitted", "permission denied", or a failure
  to resolve the hostname as errors (`error` set, `packetLoss:null`) rather
  than plain unreachability. This goes slightly beyond the contract's "probe
  throws" row, and covers DNS failures as well.
- **`connectedAt` meaning:** it is the time the connection attempt started,
  a few ms before the broker accepts it. The online status and the will for
  the same connection always carry the same value.
- **Clean shutdown:** the framework has no shutdown handler. Any exit
  (Ctrl-C, SIGTERM, a fatal error) closes the socket without an MQTT
  DISCONNECT, so the broker always publishes the will. That satisfies "never
  suppresses the last will" without adding a handler.
- **Startup tick `tickAt`:** for the tick at startup, this is the actual
  start time. Scheduled ticks use the minute boundary (`:00.000`).
- **Baseline snapshot `checkedAt`:** the earliest `checkedAt` among the
  baseline results in that tick.
- `.env.example`: unchanged. The hub adds no environment settings.
  `docs/ARCHITECTURE.md` is to be updated after acceptance, as the task
  says.

### Unresolved risks

- **Node version:** `better-sqlite3` in `node_modules` is built for Node 24
  (ABI 137). The default `node` here is v26, so the framework, including
  `main`, fails to start with it until it is rebuilt or run on Node 24. This
  is not caused by this change.
- **ICMP not permitted:** not reproduced, because this host allows ICMP
  without root. The error path is the same one verified with an
  unresolvable host.
- **History growth:** unchanged from the task's risk; pruning is out of
  scope.
- **Heartbeat consumers:** `MQTTPingTrackerAPI` was not tested against the
  new `hub` heartbeat field. Hub heartbeats are only sent by hub instances.

## Review

Not reviewed.

