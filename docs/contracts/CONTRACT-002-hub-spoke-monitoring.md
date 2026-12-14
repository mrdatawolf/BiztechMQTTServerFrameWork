# CONTRACT-002: Hub/spoke reachability and latency monitoring

Status: Approved
Approved by: Patrick
Approved date: 2026-12-11
Related tasks: TASK-002
Related ADRs: ADR-002

## Purpose

Define the observable behavior of the hub: what it reads from `checks.json`,
what it probes and when, and exactly what it publishes to MQTT. Future
consumers, including the planned threshold process from ADR-002, depend on
these topics and payloads.

## Scope

### Included

- The `hub` section of `checks.json` and how it is validated.
- How baseline, gateway and target probes are scheduled.
- MQTT topics and payloads for baseline, gateway and target results.
- The hub online/offline status topic, including the MQTT last-will
  message.
- Additions to the existing heartbeat payload.
- Relaxing the rule that `checks` must be non-empty.

### Excluded

- Warning and error latency limits, in any form (ADR-002).
- Any change to existing `checks`, `connectionTests` or their topics and
  payloads, or to `MQTTPingTrackerAPI`.
- Holding results while the broker is unreachable and sending them later.
- Pruning old history from SQLite.
- Tests run from spokes. Probing is one way, from the hub only.

## Actors

- **Hub**: a framework instance whose `checks.json` has a `hub` section.
- **MQTT broker**: on the internet. It delivers the hub's last-will message.
- **Consumers**: any MQTT subscriber, including future frontends and the
  threshold process.

## Inputs and outputs

**Input:** the `hub` section of `checks.json`:

```json
"hub": {
  "refreshMinutes": 1,
  "baseline": {
    "targets": [
      { "id": "cloudflare", "type": "icmp", "host": "1.1.1.1" },
      { "id": "google",     "type": "icmp", "host": "8.8.8.8" }
    ]
  },
  "spokes": [
    {
      "id": "eureka",
      "label": "Eureka",
      "gateway": { "type": "icmp", "host": "10.20.0.1", "path": "vpn" },
      "targets": [
        { "id": "app", "label": "App server", "type": "tcp",
          "host": "10.20.0.10", "port": 443, "path": "vpn" }
      ]
    }
  ]
}
```

| Field | Required | Rules |
|---|---|---|
| `hub.refreshMinutes` | no | Whole number from 1 to 59. Default `1`. *(Amended 2026-12-11: upper limit added, QA finding m3.)* |
| `hub.baseline` | no | If omitted, two ICMP targets are used: `cloudflare` (`1.1.1.1`) and `google` (`8.8.8.8`). |
| `hub.baseline.targets` | yes, if `baseline` is given | At least one target. |
| `hub.spokes` | yes | At least one spoke. |
| spoke `id` | yes | Unique among spokes. Must use only ID characters (see below). |
| spoke `label` | yes | Non-empty string. |
| spoke `gateway` | no | At most one. It has no `id`. |
| spoke `targets` | yes | At least one target. |
| target `id` | yes (not for gateway) | ID characters only. Unique within its spoke, or within the baseline. |
| target `label` | no | Defaults to `id`. |
| `type` | yes | `icmp` or `tcp`. |
| `host` | yes | Non-empty hostname or IP address. |
| `port` | `tcp` only | Whole number from 1 to 65535. Not allowed for `icmp`. |
| `path` | spoke gateway and targets | `vpn` or `direct`. Not allowed on baseline targets, which are always `direct`. |
| `count` | no, `icmp` only | Pings per probe. Whole number from 1 to 10. Default `4`. |
| `timeout` | no, `tcp` only | Connect timeout in ms. Whole number from 100 to 10000. Default `5000`. |

**ID characters:** letters, digits, `_` and `-` (`^[A-Za-z0-9_-]+$`). IDs
appear in MQTT topics, so `/`, `+`, `#` and spaces are not allowed.

**Outputs:** MQTT messages (see Interfaces) and SQLite history rows.

## Preconditions

- `checks.json` exists and parses.
- To run ICMP probes, the hub host allows them (`CAP_NET_RAW` or a setuid
  `ping`). Without that permission the probe fails as described under
  Failure behavior.

## Required behavior

### Configuration

- `checks.json` is valid when at least one of these is configured: a
  non-empty `checks`, a non-empty `connectionTests`, or a `hub` section. An
  empty `checks` array or a missing `checks` key is allowed when another
  section is present.
- When `hub` is present, every rule in the input table is enforced at
  startup. The hub fails fast on the first violation (see Failure behavior).
- A spoke with at least one `vpn` target and no `gateway` produces this
  startup warning, and the hub continues:
  `[HUB] Spoke "<id>" has VPN targets but no gateway; configuring its router/firewall as "gateway" is strongly recommended.`

### Probing

- Every `refreshMinutes`, on the minute boundary (matching the existing
  scheduler), the hub runs one **tick**. It also runs one tick immediately
  at startup.
- In a tick, all baseline targets, gateways and spoke targets are probed at
  the same time.
- `icmp` sends `count` pings and reports min, max, average and standard
  deviation, plus packet loss.
- `tcp` makes one TCP connection attempt and reports the connect time.
- A tick is complete when every probe in it has finished. Results are
  published only after that, so the snapshots described next come from the
  same tick.
- If a tick is still running when the next one is due, the new tick is
  skipped and `[HUB] Previous tick still running; skipping` is logged.

### Snapshots (raw facts, not judgments)

- **Baseline snapshot:** this tick's baseline results summarized as
  `respondedTargets`, `totalTargets` and `checkedAt`, plus
  `available = respondedTargets >= 1`. "At least one responds" is the agreed
  definition of "hub internet up". It is attached to every gateway and
  target result.
- **Gateway snapshot:** this tick's result for the spoke's gateway. It is
  attached to every target result of that spoke, and is `null` when the
  spoke has no gateway.

### Recording and publishing

- Every baseline, gateway and target result is recorded in the SQLite
  history. The record key is `hub:baseline:<targetId>`,
  `hub:<spokeId>:gateway` or `hub:<spokeId>:target:<targetId>`, so it cannot
  collide with existing check IDs. The existing `connectionStats` fields are
  computed per key.
- Every result is published with QoS 1 and retained, to the topics under
  Interfaces.
- No hub message is published under `connections/`.

### Online/offline status

- When a `hub` section is configured, the MQTT connection registers a
  **last will**: QoS 1, retained, on `<projectId>/<systemId>/hub/status`,
  with an `offline` payload.
- After every successful connection, including reconnects, the hub
  publishes an `online` payload to the same topic, QoS 1, retained.
- The hub never ends the MQTT session in a way that suppresses the last
  will without first publishing `offline` itself.

### Heartbeat

- When `hub` is configured, the existing heartbeat payload gains a `hub`
  field (see Interfaces). When it is not configured, the field is absent.
  Existing heartbeat fields, topic, timing and flags are unchanged.

## Postconditions and invariants

- No warning or error limit appears in hub config, payloads, history or
  logs.
- Behavior with no `hub` section is the same as today.
- Every published hub result is also in the SQLite history.
- Latency values are in milliseconds, rounded to at most 3 decimal places.
  `packetLoss` is a percentage from 0 to 100. Timestamps are ISO 8601 UTC.
- Latency is never published as a string. Unknown values are `null`.

## Failure behavior

| Situation | Behavior |
|---|---|
| Invalid `hub` config | Exit non-zero before connecting to the broker. The error names the field path and the rule, for example `hub.spokes[2].targets[0].port: required for tcp`. |
| Target unreachable | `available: false`. All latency fields are `null`. `packetLoss: 100`. `error: null`. Published normally. |
| Hostname cannot be resolved (icmp or tcp) | `available: false`. Latency fields are `null`. `packetLoss: null`. `error` holds the message. Published normally. *(Amended 2026-12-11: QA finding m4, so both probe types report this the same way.)* |
| Probe throws (for example, ICMP not permitted) | `available: false`. Latency fields are `null`. `packetLoss: null`. `error` holds the message. Published normally. Other probes are not affected. |
| The ping library returns `'unknown'` for a value | That field is `null`. |
| Broker unreachable | Results are still recorded in SQLite. Publishing is skipped with the existing `Not connected` warning, and nothing is held to send later. The broker publishes the last will. |
| All baseline targets fail | Gateway and target results still publish, carrying a baseline snapshot with `available: false`. |

## Interfaces

### Topics

| Topic | Content |
|---|---|
| `<projectId>/<systemId>/hub/baseline/<targetId>` | Baseline result |
| `<projectId>/<systemId>/hub/spokes/<spokeId>/gateway` | Gateway result |
| `<projectId>/<systemId>/hub/spokes/<spokeId>/targets/<targetId>` | Target result |
| `<projectId>/<systemId>/hub/status` | Online/offline status, including the last will |
| `<projectId>/<systemId>/heartbeat` | Existing heartbeat, with the added `hub` field |

All are QoS 1 and retained. Consumers can subscribe to
`<projectId>/<systemId>/hub/#`, or to `+/+/hub/#` for every hub.

### Result payload (baseline, gateway and target)

```json
{
  "kind": "hub_result",
  "role": "target",
  "projectId": "…", "systemId": "…", "locationLabel": "NOC",
  "spokeId": "eureka", "spokeLabel": "Eureka",
  "targetId": "app", "targetLabel": "App server",
  "type": "tcp", "host": "10.20.0.10", "port": 443, "path": "vpn",
  "available": true,
  "latencyMs": 24.1,
  "latencyMinMs": 24.1, "latencyMaxMs": 24.1, "latencyAvgMs": 24.1,
  "latencyStdDevMs": null,
  "packetLoss": 0,
  "probesSent": 1,
  "error": null,
  "checkedAt": "2026-12-11T15:00:00.412Z",
  "lastReceived": "2026-12-11T15:00:00.412Z",
  "tickAt": "2026-12-11T15:00:00.000Z",
  "refreshMinutes": 1,
  "rollingPacketLoss10": 0,
  "consecutiveFailures": 0,
  "consecutiveSuccesses": 42,
  "transitions1h": 0,
  "baseline": {
    "available": true, "respondedTargets": 2, "totalTargets": 2,
    "checkedAt": "2026-12-11T15:00:00.380Z"
  },
  "gateway": {
    "available": true, "latencyAvgMs": 21.7,
    "checkedAt": "2026-12-11T15:00:00.395Z"
  }
}
```

Field rules:

- `role` is `baseline`, `gateway` or `target`.
- `spokeId` and `spokeLabel` are omitted for `baseline`.
- `targetId` and `targetLabel` are `"gateway"` for `gateway` results.
- `port` appears only for `tcp`. `path` is `direct` for baseline results.
- `latencyMs` equals `latencyAvgMs`, matching the meaning of the existing
  `icmp`/`tcp` field.
- For `tcp`: min, max and average are the single connect time,
  `latencyStdDevMs` is `null`, `packetLoss` is `0` or `100`, and
  `probesSent` is `1`.
- For `icmp`: `probesSent` equals `count`.
- `lastReceived` is `checkedAt` when the target is available, otherwise
  `null`, matching existing checks.
- `tickAt` is the scheduled start of the tick. It is the same for every
  result from one tick.
- `baseline` is present for `gateway` and `target` results and omitted for
  `baseline` results.
- `gateway` is present only for `target` results, and is `null` when the
  spoke has no gateway.

### Status payload

```json
{ "state": "online",  "projectId": "…", "systemId": "…", "locationLabel": "NOC",
  "connectedAt": "2026-12-11T14:59:58.000Z", "serverStarted": "2026-12-11T14:59:57.000Z" }
```

The last-will message has the same shape with `"state": "offline"`. The
broker sends it at an unknown later time, so `connectedAt` identifies the
session that was lost. It is not the time of the outage.

### Heartbeat addition

```json
"hub": {
  "refreshMinutes": 1,
  "baseline": [ { "id": "cloudflare", "type": "icmp", "host": "1.1.1.1" } ],
  "spokes": [
    { "id": "eureka", "label": "Eureka",
      "gateway": { "type": "icmp", "host": "10.20.0.1", "path": "vpn" },
      "targets": [ { "id": "app", "label": "App server", "type": "tcp",
                     "host": "10.20.0.10", "port": 443, "path": "vpn" } ] }
  ]
}
```

`gateway` is `null` when it is not configured.

## UX expectations

- The startup console summary lists the hub's baseline targets and each
  spoke with its gateway, or `(no gateway)`, and its targets.
- Each tick logs one line per result, consistent with the existing
  `[CHECK]` log lines.

## Validation requirements

- Run against a local broker with two spokes (one with a VPN gateway and a
  `tcp` target, one `direct` with no gateway) and the default baseline.
  Subscribe to `#` and check every topic and field against this contract.
- Run with an unreachable target, with no ICMP permission, and with every
  baseline target unreachable. Confirm each matching Failure behavior row.
- Kill the process (`kill -9`) and confirm the broker publishes the retained
  `offline` status. Restart it and confirm `online` is published.
- Try each invalid-config rule once. Confirm that it exits non-zero and that
  the error names the field path.
- Run a config with no `hub` section, and confirm the topics and payloads are
  identical to the current behavior.
- Run a `hub`-only config with no `checks` key, and confirm it starts.

## Open questions

1. **Status topic scope:** the last will is registered only when `hub` is
   configured, and it lives under `.../hub/status`. Should every framework
   instance get one later, at `.../status`? This contract does not change
   that, and it would be a separate decision.
  - most servers will not have a hub/spoke section.
2. **Tick overlap:** this contract skips a tick that is still running.
   Worst case with the defaults: 4 ICMP pings and 5 s timeouts is about 25
   s, which is well under 1 minute. Confirm skipping is acceptable.
  - skipping is acceptable.
