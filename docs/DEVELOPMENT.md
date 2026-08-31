# Development Guide

Fill in project-specific operational details as the stack is selected.

## Technology stack

Not yet selected.

## Repository layout

Not yet defined beyond the development-system scaffold.

## Setup and commands

Document installation, development, build, lint, type-check, and test commands.

## Coding conventions

Document language, formatting, naming, dependency, and compatibility rules.

## Testing philosophy

Document required test levels, coverage expectations, fixtures, and manual checks.

## Security and privacy

Document secrets handling, data classification, dependency, and reporting rules.

### MQTT broker authentication (TASK-001 / ADR-001)

Every deployed instance authenticates to the broker with
`MQTT_USERNAME`/`MQTT_PASSWORD` — these are required, not optional; the
framework fails fast at startup if either is unset (CONTRACT-001). This is
a first, smaller step; the connection is not yet encrypted (TLS is a
deferred follow-up — see ADR-001).

**Credential convention:** each field site gets its own broker account,
named after that site's `SYSTEM_ID` or `LOCATION_LABEL`, rather than one
account shared across sites. This costs nothing extra and lets a single
compromised site's credentials be rotated or revoked without affecting
others.

**Broker-side setup (Mosquitto):** keep `/etc/mosquitto/mosquitto.conf` as
the minimal package-managed base (`persistence`, `log_dest`,
`include_dir /etc/mosquitto/conf.d`) and put local configuration in
`/etc/mosquitto/conf.d/` as its own header comment recommends:

- `conf.d/listeners.conf` — network listeners (e.g. `1883` for MQTT,
  `9001` for websockets), with `protocol`/`socket_domain` lines placed
  directly under the listener they apply to.
- `conf.d/auth.conf`:
  ```
  allow_anonymous false
  password_file /etc/mosquitto/passwd
  ```

Create/manage the password file:
```bash
sudo mosquitto_passwd -c /etc/mosquitto/passwd <site_username>   # first user
sudo mosquitto_passwd /etc/mosquitto/passwd <another_site_username>  # add more, no -c
sudo chown mosquitto:mosquitto /etc/mosquitto/passwd
sudo chmod 640 /etc/mosquitto/passwd
sudo systemctl restart mosquitto   # listener/auth changes need a full restart, not reload
```

**Before cutover:** `allow_anonymous false` is broker-wide unless
`per_listener_settings true` is set and configured per listener — it also
affects any other client connecting to the broker (e.g. a websocket
dashboard on port 9001), not just this framework. Confirm nothing else
relies on anonymous access before restarting the broker in production.

Validate against the broker directly before touching any field site:
```bash
mosquitto_pub -h <broker> -t test/topic -m "hi"                       # should fail
mosquitto_pub -h <broker> -u <user> -P <password> -t test/topic -m "hi"  # should succeed
```

**Rollout:** coordinated hard cutover across all field locations (no
fallback period) — every site's `.env` must have valid
`MQTT_USERNAME`/`MQTT_PASSWORD` set, and the broker must already have
`allow_anonymous false` with matching accounts, before the updated
framework build is deployed anywhere.
