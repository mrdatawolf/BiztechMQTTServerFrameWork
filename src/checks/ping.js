const net = require('net');

// TCP: no elevated privileges required.
function tcpPing(host, port, timeout = 5000) {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    socket.setTimeout(timeout);

    socket.connect(port, host, () => {
      const latencyMs = Date.now() - start;
      socket.destroy();
      resolve({ available: true, latencyMs, packetLoss: 0 });
    });

    // err is passed through for callers that want it (the hub's tcpProbe);
    // the existing tcp check only reads available/latencyMs/packetLoss.
    const fail = (err) => {
      socket.destroy();
      resolve({ available: false, latencyMs: null, packetLoss: 100, err: err || null });
    };

    socket.on('error', fail);
    socket.on('timeout', () => fail(null));
  });
}

// ICMP: requires CAP_NET_RAW or a setuid ping binary on Linux.
// If the 'ping' package cannot send ICMP packets it will throw; the check
// catches that and surfaces it in the error field.
async function icmpPing(host, count = 4) {
  const pingLib = require('ping');
  const res = await pingLib.promise.probe(host, { count, timeout: 5 });
  return {
    available: res.alive,
    latencyMs: res.alive ? parseFloat(res.avg) : null,
    packetLoss: parseFloat(res.packetLoss) || 0,
  };
}

async function tcp(check) {
  const { id, label, config } = check;
  const { host, port = 80, timeout = 5000 } = config;
  const checkedAt = new Date().toISOString();

  let available = false;
  let latencyMs = null;
  let packetLoss = null;
  let error = null;

  try {
    const result = await tcpPing(host, port, timeout);
    available = result.available;
    latencyMs = result.latencyMs;
    packetLoss = result.packetLoss;
  } catch (err) {
    error = err.message;
  }

  return { type: 'tcp', id, label, host, port, available, latencyMs, packetLoss, lastReceived: available ? checkedAt : null, error, checkedAt };
}

async function icmp(check) {
  const { id, label, config } = check;
  const { host, count = 4 } = config;
  const checkedAt = new Date().toISOString();

  let available = false;
  let latencyMs = null;
  let packetLoss = null;
  let error = null;

  try {
    const result = await icmpPing(host, count);
    available = result.available;
    latencyMs = result.latencyMs;
    packetLoss = result.packetLoss;
  } catch (err) {
    error = err.message;
  }

  return { type: 'icmp', id, label, host, available, latencyMs, packetLoss, lastReceived: available ? checkedAt : null, error, checkedAt };
}

// ─── Detailed probes (used by the hub) ───────────────────────────────────────
// Unlike tcp()/icmp() above, these keep min/max/avg/stddev and never return
// latency as strings: unknown values are null, rounded to 3 decimals.

const round3 = (v) => Math.round(v * 1000) / 1000;
const toNum = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? round3(n) : null;
};

// System ping reports these on stderr without failing the probe, so the
// library returns alive=false. Surface them as errors instead of "unreachable".
const PING_ERROR_RE = /not permitted|permission denied|unknown host|not known|name resolution|cannot resolve/i;

async function icmpProbe(host, count = 4) {
  const pingLib = require('ping');
  // The ping library ignores "count"; "min_reply" is what becomes `ping -c N`.
  const res = await pingLib.promise.probe(host, { min_reply: count, timeout: 5 });
  if (!res.alive) {
    const errLine = String(res.output || '').split('\n').find((l) => PING_ERROR_RE.test(l));
    if (errLine) {
      return { available: false, latencyMinMs: null, latencyMaxMs: null, latencyAvgMs: null, latencyStdDevMs: null, packetLoss: null, error: errLine.trim() };
    }
    return { available: false, latencyMinMs: null, latencyMaxMs: null, latencyAvgMs: null, latencyStdDevMs: null, packetLoss: toNum(res.packetLoss) ?? 100, error: null };
  }
  return {
    available: true,
    latencyMinMs: toNum(res.min),
    latencyMaxMs: toNum(res.max),
    latencyAvgMs: toNum(res.avg),
    latencyStdDevMs: toNum(res.stddev),
    packetLoss: toNum(res.packetLoss),
    error: null,
  };
}

// DNS failures are configuration/resolution errors, not unreachability;
// report them the same way icmpProbe does (CONTRACT-002 failure table).
const DNS_ERROR_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'EAI_NONAME', 'EAI_NODATA']);

async function tcpProbe(host, port, timeout = 5000) {
  const r = await tcpPing(host, port, timeout);
  if (!r.available && r.err && DNS_ERROR_CODES.has(r.err.code)) {
    return { available: false, latencyMinMs: null, latencyMaxMs: null, latencyAvgMs: null, latencyStdDevMs: null, packetLoss: null, error: r.err.message };
  }
  const ms = r.available ? round3(r.latencyMs) : null;
  return { available: r.available, latencyMinMs: ms, latencyMaxMs: ms, latencyAvgMs: ms, latencyStdDevMs: null, packetLoss: r.packetLoss, error: null };
}

module.exports = { tcp, icmp, icmpProbe, tcpProbe };
