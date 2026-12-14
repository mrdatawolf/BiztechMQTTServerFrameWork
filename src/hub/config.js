// Validates and normalizes the "hub" section of checks.json (CONTRACT-002).
// Throws on the first violation, naming the field path and the rule.

const ID_RE = /^[A-Za-z0-9_-]+$/;
const TYPES = ['icmp', 'tcp'];
const PATHS = ['vpn', 'direct'];

const DEFAULT_BASELINE = [
  { id: 'cloudflare', type: 'icmp', host: '1.1.1.1' },
  { id: 'google', type: 'icmp', host: '8.8.8.8' },
];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

function fail(field, rule) {
  throw new Error(`${field}: ${rule}`);
}

// kind: 'baseline' | 'gateway' | 'target'
function normalizeProbe(raw, field, kind) {
  if (!isObj(raw)) fail(field, 'must be an object');

  const out = {};

  if (kind === 'gateway') {
    if (raw.id !== undefined) fail(`${field}.id`, 'not allowed (the gateway has no id)');
  } else {
    if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) fail(`${field}.id`, 'required; letters, digits, "_" and "-" only');
    out.id = raw.id;
    if (raw.label !== undefined && (typeof raw.label !== 'string' || !raw.label.trim())) fail(`${field}.label`, 'must be a non-empty string');
    out.label = raw.label ?? raw.id;
  }

  if (!TYPES.includes(raw.type)) fail(`${field}.type`, `required; one of ${TYPES.join(', ')}`);
  out.type = raw.type;

  if (typeof raw.host !== 'string' || !raw.host.trim()) fail(`${field}.host`, 'required; non-empty hostname or IP');
  out.host = raw.host.trim();

  if (raw.type === 'tcp') {
    if (!isInt(raw.port, 1, 65535)) fail(`${field}.port`, 'required for tcp; whole number 1-65535');
    out.port = raw.port;
    if (raw.count !== undefined) fail(`${field}.count`, 'only allowed for icmp');
    if (raw.timeout !== undefined && !isInt(raw.timeout, 100, 10000)) fail(`${field}.timeout`, 'whole number 100-10000 (ms)');
    out.timeout = raw.timeout ?? 5000;
  } else {
    if (raw.port !== undefined) fail(`${field}.port`, 'not allowed for icmp');
    if (raw.timeout !== undefined) fail(`${field}.timeout`, 'only allowed for tcp');
    if (raw.count !== undefined && !isInt(raw.count, 1, 10)) fail(`${field}.count`, 'whole number 1-10');
    out.count = raw.count ?? 4;
  }

  if (kind === 'baseline') {
    if (raw.path !== undefined) fail(`${field}.path`, 'not allowed on baseline targets (always direct)');
    out.path = 'direct';
  } else {
    if (!PATHS.includes(raw.path)) fail(`${field}.path`, `required; one of ${PATHS.join(', ')}`);
    out.path = raw.path;
  }

  return out;
}

function uniqueIds(items, field) {
  const seen = new Set();
  items.forEach((item, i) => {
    if (seen.has(item.id)) fail(`${field}[${i}].id`, `duplicate id "${item.id}"`);
    seen.add(item.id);
  });
}

function normalizeHub(raw) {
  if (!isObj(raw)) fail('hub', 'must be an object');

  // Capped at 59: the cron form "*/N * * * *" only fires on the hour for N >= 60.
  if (raw.refreshMinutes !== undefined && !isInt(raw.refreshMinutes, 1, 59)) {
    fail('hub.refreshMinutes', 'whole number 1-59');
  }
  const refreshMinutes = raw.refreshMinutes ?? 1;

  let baseline;
  if (raw.baseline === undefined) {
    baseline = DEFAULT_BASELINE.map((t, i) => normalizeProbe(t, `hub.baseline.targets[${i}]`, 'baseline'));
  } else {
    if (!isObj(raw.baseline)) fail('hub.baseline', 'must be an object');
    if (!Array.isArray(raw.baseline.targets) || raw.baseline.targets.length === 0) fail('hub.baseline.targets', 'required; at least one target');
    baseline = raw.baseline.targets.map((t, i) => normalizeProbe(t, `hub.baseline.targets[${i}]`, 'baseline'));
    uniqueIds(baseline, 'hub.baseline.targets');
  }

  if (!Array.isArray(raw.spokes) || raw.spokes.length === 0) fail('hub.spokes', 'required; at least one spoke');

  const spokes = raw.spokes.map((s, i) => {
    const field = `hub.spokes[${i}]`;
    if (!isObj(s)) fail(field, 'must be an object');
    if (typeof s.id !== 'string' || !ID_RE.test(s.id)) fail(`${field}.id`, 'required; letters, digits, "_" and "-" only');
    if (typeof s.label !== 'string' || !s.label.trim()) fail(`${field}.label`, 'required; non-empty string');

    const gateway = s.gateway === undefined || s.gateway === null
      ? null
      : normalizeProbe(s.gateway, `${field}.gateway`, 'gateway');

    if (!Array.isArray(s.targets) || s.targets.length === 0) fail(`${field}.targets`, 'required; at least one target');
    const targets = s.targets.map((t, j) => normalizeProbe(t, `${field}.targets[${j}]`, 'target'));
    uniqueIds(targets, `${field}.targets`);

    return { id: s.id, label: s.label, gateway, targets };
  });
  uniqueIds(spokes, 'hub.spokes');

  for (const s of spokes) {
    if (!s.gateway && s.targets.some((t) => t.path === 'vpn')) {
      console.warn(`[HUB] Spoke "${s.id}" has VPN targets but no gateway; configuring its router/firewall as "gateway" is strongly recommended.`);
    }
  }

  return { refreshMinutes, baseline, spokes };
}

module.exports = { normalizeHub };
