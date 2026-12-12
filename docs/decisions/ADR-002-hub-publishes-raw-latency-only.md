# ADR-002: Hub publishes raw latency data only; thresholds live outside the hub

Status: Approved
Date: 2026-12-11
Decision owners: patrick@trustbiztech.com
Related tasks and contracts: TASK-002, CONTRACT-002 (to be drafted)

## Context

A new hub/spoke monitoring arrangement is being added (TASK-002). A hub
probes servers at each spoke, mostly through VPN tunnels, and records
reachability and latency in milliseconds. Each spoke will need its own
warning and error latency limits.

Those limits have to be judged somewhere. The hub could evaluate them and
publish a warn/error state, or it could publish raw measurements only and
leave evaluation to whatever consumes them.

This framework has always described itself as publishing raw metrics
(`package.json` description), and today the consumers decide what the raw
values mean.

## Decision

The hub publishes **raw measurements only**: reachability, latency figures,
packet loss and timestamps. It does not store, receive, evaluate or publish
per-spoke warning or error latency limits.

Per-spoke warning and error limits will be owned by a **separate, future
process** that frontends use to get and set those limits and to apply them to
the hub/spoke data. That process is out of scope for TASK-002 and will be
designed separately.

## Alternatives considered

- **Hub evaluates the limits and publishes warn/error states.** Every
  consumer would see the same verdict. Rejected because it puts policy into
  the probe, means changing the hub's configuration (and restarting it) to
  adjust a limit, and departs from the framework's raw-metrics role.
- **Hub includes the limits in each payload but does not evaluate them.**
  Rejected for the same configuration-ownership reason: the limits would
  still live in the hub's configuration.

## Consequences

### Benefits

- The hub stays a simple, policy-free probe that is consistent with the rest
  of the framework.
- Limits can be changed by the future process without touching or restarting
  the hub.

### Costs and risks

- Nothing will show warning or error latency states until the future
  threshold process exists.
- Each consumer that applies limits must apply them the same way. The future
  process should be the single owner, so consumers don't each make their own
  rules.

## Follow-up work

- Design the threshold get/set process for frontends (separate task).
