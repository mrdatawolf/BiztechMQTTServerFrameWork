const cron = require('node-cron');
const { icmpProbe, tcpProbe } = require('../checks/ping');
const { computeStats } = require('../connectionStats');

// Runs hub ticks (CONTRACT-002): probe everything concurrently, then record
// and publish once the whole tick has finished so every snapshot attached to
// a result comes from the same tick. Raw values only (ADR-002).

async function probe(p) {
  const checkedAt = new Date().toISOString();
  let r;
  try {
    r = p.type === 'tcp' ? await tcpProbe(p.host, p.port, p.timeout) : await icmpProbe(p.host, p.count);
  } catch (err) {
    r = { available: false, latencyMinMs: null, latencyMaxMs: null, latencyAvgMs: null, latencyStdDevMs: null, packetLoss: null, error: err.message || String(err) };
  }
  return { ...r, checkedAt };
}

function storeKey(role, spokeId, targetId) {
  if (role === 'baseline') return `hub:baseline:${targetId}`;
  if (role === 'gateway') return `hub:${spokeId}:gateway`;
  return `hub:${spokeId}:target:${targetId}`;
}

function createHubRunner({ config, store, publisher }) {
  const hub = config.hub;
  let running = false;

  function buildResult({ role, spoke, target, raw, tickAt }) {
    const isGateway = role === 'gateway';
    return {
      kind: 'hub_result',
      role,
      projectId: config.projectId,
      systemId: config.systemId,
      locationLabel: config.locationLabel,
      ...(spoke ? { spokeId: spoke.id, spokeLabel: spoke.label } : {}),
      targetId: isGateway ? 'gateway' : target.id,
      targetLabel: isGateway ? 'gateway' : target.label,
      type: target.type,
      host: target.host,
      ...(target.type === 'tcp' ? { port: target.port } : {}),
      path: target.path,
      available: raw.available,
      latencyMs: raw.latencyAvgMs,
      latencyMinMs: raw.latencyMinMs,
      latencyMaxMs: raw.latencyMaxMs,
      latencyAvgMs: raw.latencyAvgMs,
      latencyStdDevMs: raw.latencyStdDevMs,
      packetLoss: raw.packetLoss,
      probesSent: target.type === 'tcp' ? 1 : target.count,
      error: raw.error,
      checkedAt: raw.checkedAt,
      lastReceived: raw.available ? raw.checkedAt : null,
      tickAt,
      refreshMinutes: hub.refreshMinutes,
    };
  }

  // Each result is recorded and published on its own, so a failure on one
  // (e.g. a SQLite write error) cannot drop the rest of the tick.
  function emit(result, extra) {
    try {
      emitOne(result, extra);
    } catch (err) {
      const where = result.role === 'baseline' ? `baseline/${result.targetId}` : `${result.spokeId}/${result.targetId}`;
      console.error(`[HUB] ${where}: failed to record/publish: ${err.message || err}`);
    }
  }

  function emitOne(result, extra) {
    const key = storeKey(result.role, result.spokeId, result.targetId);
    // The store keys rows by its first argument and reads type/checkedAt from
    // the payload; record the published fields (minus derived stats).
    const recorded = { ...result, ...extra };
    store.record(key, recorded);
    const payload = { ...result, ...computeStats(store, key), ...extra };
    publisher.publishHubResult(payload);
    const where = result.role === 'baseline' ? `baseline/${result.targetId}` : `${result.spokeId}/${result.targetId}`;
    console.log(`[HUB] ${where}: ${JSON.stringify(payload)}`);
  }

  async function tick(tickAt) {
    if (running) {
      console.warn('[HUB] Previous tick still running; skipping');
      return;
    }
    running = true;
    try {
      const baselineP = Promise.all(hub.baseline.map(probe));
      const spokeP = Promise.all(hub.spokes.map((s) =>
        Promise.all([s.gateway ? probe(s.gateway) : null, Promise.all(s.targets.map(probe))])
          .then(([gateway, targets]) => ({ gateway, targets }))));
      const [baselineRaw, spokesRaw] = await Promise.all([baselineP, spokeP]);

      const baselineSnapshot = {
        available: baselineRaw.some((r) => r.available),
        respondedTargets: baselineRaw.filter((r) => r.available).length,
        totalTargets: baselineRaw.length,
        checkedAt: baselineRaw.map((r) => r.checkedAt).sort()[0],
      };

      hub.baseline.forEach((t, i) => {
        emit(buildResult({ role: 'baseline', target: t, raw: baselineRaw[i], tickAt }), {});
      });

      hub.spokes.forEach((s, i) => {
        const { gateway: gwRaw, targets: tRaw } = spokesRaw[i];
        let gatewaySnapshot = null;
        if (s.gateway) {
          emit(buildResult({ role: 'gateway', spoke: s, target: s.gateway, raw: gwRaw, tickAt }), { baseline: baselineSnapshot });
          gatewaySnapshot = { available: gwRaw.available, latencyAvgMs: gwRaw.latencyAvgMs, checkedAt: gwRaw.checkedAt };
        }
        s.targets.forEach((t, j) => {
          emit(buildResult({ role: 'target', spoke: s, target: t, raw: tRaw[j], tickAt }), { baseline: baselineSnapshot, gateway: gatewaySnapshot });
        });
      });
    } catch (err) {
      console.error(`[HUB] Tick failed: ${err.message || err}`);
    } finally {
      running = false;
    }
  }

  return {
    start() {
      tick(new Date().toISOString());
      cron.schedule(`*/${hub.refreshMinutes} * * * *`, () => {
        const at = new Date();
        at.setSeconds(0, 0);
        tick(at.toISOString());
      });
      console.log(`[SCHEDULER] hub: ${hub.baseline.length} baseline target(s), ${hub.spokes.length} spoke(s) every ${hub.refreshMinutes} min`);
    },
  };
}

module.exports = { createHubRunner };
