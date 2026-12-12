const cron = require('node-cron');

const probeInfo = ({ type, host, port, path }, withPath) => ({
  type,
  host,
  ...(type === 'tcp' ? { port } : {}),
  ...(withPath ? { path } : {}),
});

// Hub inventory added to the heartbeat when "hub" is configured (CONTRACT-002).
function hubInventory(hub) {
  return {
    refreshMinutes: hub.refreshMinutes,
    baseline: hub.baseline.map((t) => ({ id: t.id, ...probeInfo(t, false) })),
    spokes: hub.spokes.map((s) => ({
      id: s.id,
      label: s.label,
      gateway: s.gateway ? probeInfo(s.gateway, true) : null,
      targets: s.targets.map((t) => ({ id: t.id, label: t.label, ...probeInfo(t, true) })),
    })),
  };
}

function createHeartbeat(publisher, config) {
  const serverStarted = config.serverStarted || new Date().toISOString();

  function beat() {
    publisher.publishHeartbeat({
      projectId: config.projectId,
      systemId: config.systemId,
      serverStarted,
      checks: config.checks.map(({ id, type, label, schedule }) => ({ id, type, label, schedule })),
      connectionTests: config.connectionTests.map(({ id, type, label, subjectId, subjectLabel }) => ({ id, type, label, subjectId, subjectLabel })),
      ...(config.hub ? { hub: hubInventory(config.hub) } : {}),
      publishedAt: new Date().toISOString(),
    });
  }

  return {
    start() {
      beat();
      cron.schedule(config.heartbeatCron, beat);
    },
  };
}

module.exports = { createHeartbeat };
