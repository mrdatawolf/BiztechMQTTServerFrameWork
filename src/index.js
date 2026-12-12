const { loadConfig } = require('./config');
const { createPublisher } = require('./publisher');
const { createStore } = require('./store');
const { createHeartbeat } = require('./heartbeat');
const { createScheduler } = require('./scheduler');
const { runCheck } = require('./checks');
const { computeStats } = require('./connectionStats');
const { createHubRunner } = require('./hub/runner');

async function main() {
  const config = loadConfig();
  config.serverStarted = new Date().toISOString();
  const store = createStore(config.historyDbPath);
  const publisher = createPublisher(config);

  await publisher.connect();

  createHeartbeat(publisher, config).start();

  async function processCheck(check, isConnectionTest = false) {
    const result = await runCheck(check);
    store.record(check.id, result);

    let payload = { ...result, refreshMinutes: check.refreshMinutes };
    if (typeof result.available === 'boolean') {
      payload = { ...payload, ...computeStats(store, check.id) };
    }

    if (isConnectionTest) {
      // Connection tests are only published as connection tests
      publisher.publishConnectionTest(check.subjectId, check.id, {
        ...payload,
        subjectId: check.subjectId,
        subjectLabel: check.subjectLabel,
        host: check.config.host,
        projectId: config.projectId,
        systemId: config.systemId,
        locationLabel: config.locationLabel,
      });
    } else {
      // Regular checks are published as checks
      publisher.publishCheck(check.id, payload);
    }

    console.log(`[CHECK] ${check.id}: ${JSON.stringify(payload)}`);
  }

  if (config.checks.length) {
    createScheduler(config.checks, (check) => processCheck(check, false)).start();
  }
  if (config.connectionTests.length) {
    createScheduler(config.connectionTests, (check) => processCheck(check, true)).start();
  }

  if (config.hub) {
    createHubRunner({ config, store, publisher }).start();
  }

  console.log('─'.repeat(60));
  console.log('[FRAMEWORK] Running');
  console.log(`  Project : ${config.projectId}`);
  console.log(`  System  : ${config.systemId}`);
  console.log(`  Broker  : mqtt://${config.mqtt.host}:${config.mqtt.port}`);
  console.log(`  Checks  : ${config.checks.map(c => c.id).join(', ') || '(none)'}`);
  if (config.connectionTests.length) {
    console.log(`  Connections : ${config.connectionTests.map(c => `${c.id} -> ${c.subjectId}`).join(', ')}`);
  }
  if (config.hub) {
    const fmt = (p) => `${p.type} ${p.host}${p.type === 'tcp' ? `:${p.port}` : ''}`;
    console.log(`  Hub baseline : ${config.hub.baseline.map(t => `${t.id} (${fmt(t)})`).join(', ')}`);
    for (const s of config.hub.spokes) {
      console.log(`  Spoke ${s.id} (${s.label})`);
      console.log(`    gateway : ${s.gateway ? `${fmt(s.gateway)} [${s.gateway.path}]` : '(no gateway)'}`);
      for (const t of s.targets) console.log(`    target  : ${t.id} ${fmt(t)} [${t.path}]`);
    }
  }
  console.log('─'.repeat(60));
}

main().catch((err) => {
  console.error('[FATAL]', err.message || err.toString());
  if (err.stack && process.env.DEBUG) {
    console.error(err.stack);
  }
  process.exit(1);
});
