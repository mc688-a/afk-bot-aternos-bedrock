'use strict';

/**
 * Aternos Bedrock Edition 24/7 AFK Bot
 * ------------------------------------
 * Joins a Minecraft Bedrock server (e.g. Aternos) and stays online so the
 * server does not shut down for "no players online".
 * Includes a Render-ready HTTP dashboard with self-ping keep-alive.
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const express = require('express');

// bedrock-protocol is vendored (vendor/bedrock-protocol) with NetherNet HTTP
// signalling support, which Minecraft Bedrock 26.60+ servers (including
// Aternos) require instead of RakNet. NetherNet runs over WebRTC with pure JS
// (werift), so no native build toolchain is needed on Render.
require('./diag-packets');
const { createClient, ping } = require('bedrock-protocol');
const Options = require('bedrock-protocol/src/options');

// Non-blocking startup UDP diagnostics; logged so NetherNet failures can be
// triaged from the logs (blocked UDP vs remote-side rejection).
try {
  require('./diag-udp').run().catch(e => console.log('[Diag] failed', e.message));
} catch (e) {
  console.log('[Diag] failed', e.message);
}

// ---------------------------------------------------------------------------
// Settings + optional environment overrides (useful on Render)
// ---------------------------------------------------------------------------
const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'settings.json'), 'utf8'));

function envBool (name) {
  const v = String(process.env[name] || '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

if (process.env.SERVER_HOST) config.server.ip = process.env.SERVER_HOST;
if (process.env.SERVER_PORT) config.server.port = Number(process.env.SERVER_PORT);
if (process.env.SERVER_VERSION) config.server.version = process.env.SERVER_VERSION;
if (process.env.SERVER_TRANSPORT) config.server.transport = process.env.SERVER_TRANSPORT;
if (process.env.SERVER_SIGNALLING) config.server.signalling = process.env.SERVER_SIGNALLING;
if (process.env.SERVER_SIGNALLING_URL) config.server.signallingUrl = process.env.SERVER_SIGNALLING_URL;
if (process.env.BOT_USERNAME) config['bot-account'].username = process.env.BOT_USERNAME;
if (process.env.BOT_OFFLINE !== undefined) config['bot-account'].offline = envBool('BOT_OFFLINE');
if (process.env.BOT_AUTH_PASSWORD !== undefined) {
  config.utils['auto-auth'].password = process.env.BOT_AUTH_PASSWORD;
  if (process.env.BOT_AUTH_PASSWORD) config.utils['auto-auth'].enabled = true;
}

const PORT = Number(process.env.PORT) || 5000;

// ---------------------------------------------------------------------------
// Runtime state
// ---------------------------------------------------------------------------
const state = {
  status: 'starting', // starting | connecting | connected | reconnecting | stopped
  connected: false,
  name: config.name || 'AFK Bot',
  username: config['bot-account'].username,
  host: config.server.ip,
  port: Number(config.server.port) || 19132,
  version: null,
  serverVersion: null,
  serverMotd: null,
  playersOnline: null,
  playersMax: null,
  startedAt: Date.now(),
  connectedAt: null,
  reconnectAttempts: 0,
  lastDisconnect: null,
  lastError: null,
  logs: []
};

function log (...args) {
  const line = `${new Date().toISOString()} ${args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`;
  console.log(line);
  state.logs.push(line);
  if (state.logs.length > 150) state.logs.splice(0, state.logs.length - 150);
}

// ---------------------------------------------------------------------------
// Discord webhook (optional)
// ---------------------------------------------------------------------------
function sendWebhook (eventName, title, description) {
  const d = config.discord || {};
  if (!d.enabled || !d.webhookUrl || !/^https:\/\//.test(d.webhookUrl)) return;
  if (d.events && d.events[eventName] === false) return;
  let body;
  try {
    body = JSON.stringify({
      username: config.name || 'AFK Bot',
      embeds: [{
        title,
        description: String(description || '').slice(0, 1900),
        color: eventName === 'connect' ? 0x2ecc71 : 0xe74c3c,
        timestamp: new Date().toISOString()
      }]
    });
  } catch (_) { return; }
  try {
    const req = https.request(d.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    }, res => { res.resume(); });
    req.on('error', () => {});
    req.end(body);
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// Version helpers
// ---------------------------------------------------------------------------
function latestSupportedVersion () {
  let best = null;
  let bestProto = -1;
  for (const [ver, proto] of Object.entries(Options.Versions)) {
    if (typeof proto === 'number' && proto > bestProto) {
      bestProto = proto;
      best = ver;
    }
  }
  return best;
}

function nethernetOptions () {
  const host = config.server.ip;
  const port = Number(config.server.port) || 19132;
  const signalling = config.server.signalling || 'http';
  const isLocal = host === 'localhost' || host === '127.0.0.1' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  const url = config.server.signallingUrl || `${isLocal ? 'http' : 'https'}://${host}:${port}`;
  const options = { signalling, url };

  // Optional TURN relay for hosts that block outbound UDP (e.g. Render free
  // web services): WebRTC candidates are gathered over TURN/TCP or TURN/TLS.
  const turnUrl = (process.env.BOT_TURN_URL || config.server.turnUrl || '').trim();
  if (turnUrl) {
    const username = process.env.BOT_TURN_USERNAME || config.server.turnUsername || '';
    const credential = process.env.BOT_TURN_PASSWORD || config.server.turnPassword || '';
    options.credentials = [{ urls: turnUrl, username, credential }];
    const policy = (process.env.BOT_ICE_POLICY || config.server.iceTransportPolicy || 'relay').trim();
    if (policy) options.iceTransportPolicy = policy;
    if (envBool('BOT_FORCE_TURN') || config.server.forceTurn) options.forceTurn = true;
    const tlsServername = process.env.BOT_TURN_TLS_SERVERNAME || config.server.turnTlsServername;
    if (tlsServername) options.turnTlsOptions = { servername: tlsServername };
  }
  return options;
}

function versionForProtocol (protocol) {
  return Object.keys(Options.Versions).find(v => Options.Versions[v] === protocol) || null;
}

async function pingServer (host, port) {
  const nethernet = nethernetOptions();
  const ad = await ping({
    host,
    port,
    transport: config.server.transport || 'nethernet',
    nethernet,
    timeout: 10000
  });
  if (ad.motd && /server not found/i.test(ad.motd)) {
    throw new Error('Aternos reports server not found / offline');
  }
  return ad;
}

// ---------------------------------------------------------------------------
// Bot connection
// ---------------------------------------------------------------------------
let client = null;
let reconnectTimer = null;
let antiAfkTimer = null;
let chatTimer = null;
let shuttingDown = false;

let tickCounter = 0n;
let currentPos = null;
let currentYaw = 0;
let registerAttempted = false;

function clearBotTimers () {
  if (antiAfkTimer) { clearInterval(antiAfkTimer); antiAfkTimer = null; }
  if (chatTimer) { clearInterval(chatTimer); clearTimeout(chatTimer); chatTimer = null; }
}

function sendChat (c, message) {
  if (!c || !state.connected) return false;
  try {
    c.queue('text', {
      needs_translation: false,
      category: 'authored',
      type: 'chat',
      source_name: config['bot-account'].username,
      message,
      xuid: '',
      platform_chat_id: '',
      has_filtered_message: false
    });
    return true;
  } catch (e) {
    log(`[Chat] Could not send message: ${e.message || e}`);
    return false;
  }
}

function sendAuthInput (c) {
  if (!currentPos || !c.entityId) return;
  tickCounter += 20n;
  currentYaw = (currentYaw + 7) % 360;
  c.queue('player_auth_input', {
    pitch: 0,
    yaw: currentYaw,
    position: currentPos,
    move_vector: { x: 0, z: 0 },
    head_yaw: currentYaw,
    input_data: [],
    input_mode: 'mouse',
    play_mode: 'normal',
    interaction_model: 'crosshair',
    interact_rotation: { x: 0, z: 0 },
    tick: tickCounter,
    delta: { x: 0, y: 0, z: 0 },
    transaction: undefined,
    item_stack_request: undefined,
    block_action: undefined,
    vehicle_rotation: undefined,
    predicted_vehicle: undefined,
    analogue_move_vector: { x: 0, z: 0 },
    camera_orientation: { x: 0, y: 0, z: 0 },
    raw_move_vector: { x: 0, z: 0 }
  });
}

function startAntiAfk (c) {
  if (antiAfkTimer) { clearInterval(antiAfkTimer); antiAfkTimer = null; }
  const aa = config.utils['anti-afk'] || {};
  if (aa.enabled === false) return;
  const interval = Math.max(3000, Number(aa.interval) || 10000);
  antiAfkTimer = setInterval(() => {
    if (client !== c || !state.connected) return;
    try {
      c.queue('animate', {
        action_id: 'swing_arm',
        runtime_entity_id: c.entityId,
        data: 0,
        has_swing_source: false,
        hand: 'main_hand'
      });
      sendAuthInput(c);
    } catch (e) {
      log(`[AntiAFK] ${e.message || e}`);
    }
  }, interval);
  log(`[AntiAFK] Enabled (every ${Math.round(interval / 1000)}s)`);
}

function startChatLoop (c) {
  if (chatTimer) { clearInterval(chatTimer); clearTimeout(chatTimer); chatTimer = null; }
  const cm = config.utils['chat-messages'] || {};
  if (!cm.enabled || !Array.isArray(cm.messages) || !cm.messages.length) return;
  const delay = Math.max(15000, Number(cm['repeat-delay']) || 60000);
  let idx = 0;
  const send = () => {
    if (client !== c || !state.connected) return;
    const msg = cm.messages[idx % cm.messages.length];
    idx++;
    if (sendChat(c, msg)) log(`[Chat] Sent: ${msg}`);
  };
  if (cm.repeat) {
    chatTimer = setInterval(send, delay);
  } else {
    chatTimer = setTimeout(send, delay);
  }
  log(`[Chat] Auto messages enabled (every ${Math.round(delay / 1000)}s)`);
}

function onSpawn (c) {
  if (c !== client) return;
  state.connected = true;
  state.status = 'connected';
  state.connectedAt = Date.now();
  state.reconnectAttempts = 0;
  state.lastDisconnect = null;
  registerAttempted = false;
  log(`[Bot] [+] Spawned on ${config.server.ip}:${config.server.port} (${config['bot-account'].username})`);
  sendWebhook('connect', 'Bot Connected', `${config['bot-account'].username} joined ${config.server.ip}:${config.server.port}`);

  startAntiAfk(c);
  startChatLoop(c);

  const auth = config.utils['auto-auth'] || {};
  if (auth.enabled && auth.password) {
    setTimeout(() => {
      if (client !== c || !state.connected) return;
      if (sendChat(c, `/login ${auth.password}`)) log('[Auth] Sent /login command');
    }, 1500);
  }
}

async function startBot () {
  clearBotTimers();
  if (client) {
    const old = client;
    client = null;
    try { old.removeAllListeners(); old.close(); } catch (_) {}
  }

  const host = config.server.ip;
  const port = Number(config.server.port) || 19132;
  const username = config['bot-account'].username;
  const offline = !!config['bot-account'].offline;
  const configuredVersion = config.server.version;

  state.status = state.reconnectAttempts ? 'reconnecting' : 'connecting';
  state.username = username;
  state.host = host;
  state.port = port;
  currentPos = null;
  tickCounter = 0n;

  let serverVersion = null;
  let discoveredVersion = null;
  try {
    const ad = await pingServer(host, port);
    serverVersion = ad.gameVersion || ad.version || null;
    state.serverMotd = ad.motd;
    state.serverVersion = serverVersion;
    state.playersOnline = ad.playersOnline;
    state.playersMax = ad.playersMax;
    if (ad.protocol) discoveredVersion = versionForProtocol(Number(ad.protocol));
    log(`[Ping] ${ad.motd} | ${ad.playersOnline}/${ad.playersMax} players | server ${serverVersion || '?'} (protocol ${ad.protocol || '?'})`);
  } catch (e) {
    log(`[Ping] No response from ${host}:${port} (${e.message || e}). Server may be offline/sleeping.`);
  }

  let requestedVersion = configuredVersion && configuredVersion !== 'auto' ? String(configuredVersion) : null;
  if (requestedVersion && !Options.Versions[requestedVersion]) {
    log(`[Version] "${requestedVersion}" is not a known client version (e.g. ${Options.CURRENT_VERSION}); using auto.`);
    requestedVersion = null;
  }
  const version = requestedVersion ||
    (discoveredVersion && Options.Versions[discoveredVersion] ? discoveredVersion : latestSupportedVersion());
  state.version = version;
  if (serverVersion && serverVersion !== version) {
    log(`[Version] Server reports ${serverVersion}; connecting with compatible protocol data ${version}`);
  }

  const nethernet = nethernetOptions();
  const transport = config.server.transport || 'nethernet';
  log(`[Bot] Connecting to ${host}:${port} as ${username} (${offline ? 'offline' : 'xbox'} mode, ${transport}, version ${version}, signalling ${nethernet.url})`);

  const opts = {
    host,
    port,
    username,
    offline,
    transport,
    nethernet,
    connectTimeout: 45000,
    pingTimeout: 15000,
    conLog: (msg) => log(`[Net] ${msg}`)
  };
  if (requestedVersion) opts.version = requestedVersion;
  if (!offline) {
    opts.profilesFolder = path.join(__dirname, 'auth-cache');
    opts.onMsaCode = (data) => {
      log(`[Auth] Microsoft login needed: open ${data.verificationUri} and enter code ${data.userCode}`);
    };
  }

  const c = createClient(opts);
  client = c;

  c.on('start_game', (p) => {
    if (p && p.player_position) {
      currentPos = { x: p.player_position.x, y: p.player_position.y, z: p.player_position.z };
    }
    if (p && p.rotation) {
      currentYaw = (p.rotation.z !== undefined ? p.rotation.z : p.rotation.x) || 0;
    }
    tickCounter = 0n;
  });

  c.on('spawn', () => onSpawn(c));

  c.on('text', (packet) => {
    if (!packet) return;
    const msg = packet.message !== undefined ? String(packet.message) : '';
    const src = packet.source_name ? `${packet.source_name}: ` : '';
    if (config.utils['chat-log'] !== false) log(`[Chat] ${src}${msg}`);

    const auth = config.utils['auto-auth'] || {};
    if (auth.enabled && auth.password && !registerAttempted) {
      const lower = msg.toLowerCase();
      if (lower.includes('register') || lower.includes('not registered')) {
        registerAttempted = true;
        if (sendChat(c, `/register ${auth.password} ${auth.password}`)) log('[Auth] Sent /register command');
      }
    }
  });

  c.on('kick', (packet) => {
    const msg = packet && packet.message ? packet.message : 'kicked';
    log(`[Bot] Kicked by server: ${msg}`);
    state.lastDisconnect = { at: Date.now(), reason: `Kicked: ${msg}` };
  });

  c.on('error', (err) => {
    if (client !== c) return;
    const msg = err && err.message ? err.message : String(err);
    state.lastError = msg;
    log(`[Error] ${msg}`);
    try { c.close(); } catch (_) {}
  });

  c.on('close', () => {
    if (client !== c || c._closedHandled) return;
    c._closedHandled = true;
    clearBotTimers();
    state.connected = false;
    state.connectedAt = null;
    if (!state.lastDisconnect) state.lastDisconnect = { at: Date.now(), reason: 'connection closed' };
    log(`[Bot] Disconnected: ${state.lastDisconnect.reason}`);
    sendWebhook('disconnect', 'Bot Disconnected', state.lastDisconnect.reason);
    scheduleReconnect();
  });

  // createClient() performs NetherNet HTTP discovery, version mapping,
  // init() and connect() internally.
}

function scheduleReconnect () {
  if (shuttingDown) return;
  if (config.utils['auto-reconnect'] === false) {
    state.status = 'stopped';
    log('[Bot] Auto-reconnect is disabled.');
    return;
  }
  if (reconnectTimer) return;
  state.reconnectAttempts++;
  const base = Number(config.utils['auto-reconnect-delay']) || 5000;
  const max = Number(config.utils['max-reconnect-delay']) || 30000;
  const delay = Math.min(max, base + (state.reconnectAttempts - 1) * 2000);
  state.status = 'reconnecting';
  log(`[Bot] Reconnecting in ${Math.round(delay / 1000)}s (attempt #${state.reconnectAttempts})...`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    startBot().catch((err) => {
      const msg = err && err.message ? err.message : String(err);
      state.lastError = msg;
      log(`[Bot] Connection setup failed: ${msg}`);
      scheduleReconnect();
    });
  }, delay);
}

// ---------------------------------------------------------------------------
// Express dashboard (keeps Render free web service alive)
// ---------------------------------------------------------------------------
const app = express();

function fmtDuration (ms) {
  if (!ms || ms < 0) return '-';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}h ${m}m ${sec}s`;
}

function escapeHtml (str) {
  return String(str).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

app.get('/health', (req, res) => res.json({ ok: true, status: state.status, connected: state.connected }));

app.get('/diag/udp', async (req, res) => {
  const dgram = require('dgram');
  const dns = require('dns');
  const targets = [
    { name: 'dns-1.1.1.1', host: '1.1.1.1', port: 53, payload: Buffer.from('00001000000100000000000000000000', 'hex') },
    { name: 'stun.l.google.com:19302', host: 'stun.l.google.com', port: 19302, payload: Buffer.from('00010000000000000000000000000000', 'hex') }
  ];
  const results = [];
  for (const t of targets) {
    const started = Date.now();
    const ip = /^\d+\.\d+\.\d+\.\d+$/.test(t.host) ? t.host : await new Promise(resolve => dns.lookup(t.host, { family: 4 }, (err, addr) => resolve(err ? null : addr)));
    const result = await new Promise(resolve => {
      if (!ip) return resolve({ name: t.name, error: 'dns lookup failed' });
      const sock = dgram.createSocket('udp4');
      let done = false;
      const finish = (r) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { sock.close(); } catch {}
        resolve({ name: t.name, ip, port: t.port, ms: Date.now() - started, ...r });
      };
      const timer = setTimeout(() => finish({ error: 'timeout' }), 5000);
      sock.on('error', e => finish({ error: e.message }));
      sock.on('message', (msg) => finish({ ok: true, replyBytes: msg.length, replyHex: msg.subarray(0, 32).toString('hex') }));
      sock.send(t.payload, t.port, ip, err => { if (err) finish({ error: err.message }); });
    });
    results.push(result);
  }
  res.json({ results });
});

app.get('/status', (req, res) => {
  res.json({
    status: state.status,
    connected: state.connected,
    username: state.username,
    server: `${state.host}:${state.port}`,
    serverVersion: state.serverVersion,
    clientVersion: state.version,
    uptimeMs: Date.now() - state.startedAt,
    connectedForMs: state.connectedAt ? Date.now() - state.connectedAt : 0,
    reconnectAttempts: state.reconnectAttempts,
    lastDisconnect: state.lastDisconnect,
    lastError: state.lastError,
    logs: state.logs.slice(-60)
  });
});

app.get('/', (req, res) => {
  const connected = state.connected;
  const badgeColor = connected ? '#2ecc71' : (state.status === 'reconnecting' ? '#f39c12' : '#e74c3c');
  const logsHtml = state.logs.slice(-50).map(l => escapeHtml(l)).join('\n');
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="5">
<title>${escapeHtml(config.name || 'AFK Bot')} - Status</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0f172a; color: #e2e8f0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
  .wrap { max-width: 900px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { font-size: 22px; margin: 0 0 16px; display: flex; align-items: center; gap: 10px; }
  .dot { width: 12px; height: 12px; border-radius: 50%; background: ${badgeColor}; box-shadow: 0 0 10px ${badgeColor}; display: inline-block; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 14px 16px; }
  .label { font-size: 12px; color: #94a3b8; text-transform: uppercase; letter-spacing: .05em; }
  .value { font-size: 17px; margin-top: 6px; word-break: break-word; }
  .status { color: ${badgeColor}; font-weight: 700; text-transform: capitalize; }
  pre { background: #020617; border: 1px solid #334155; border-radius: 10px; padding: 12px; overflow-x: auto; font-size: 12px; line-height: 1.5; max-height: 420px; overflow-y: auto; }
  h2 { font-size: 15px; margin: 24px 0 8px; color: #cbd5e1; }
</style>
</head>
<body>
<div class="wrap">
  <h1><span class="dot"></span>${escapeHtml(config.name || 'AFK Bot')} <span class="status">- ${escapeHtml(state.status)}</span></h1>
  <div class="grid">
    <div class="card"><div class="label">Status</div><div class="value status">${escapeHtml(state.status)}${connected ? ' (in-game)' : ''}</div></div>
    <div class="card"><div class="label">Server</div><div class="value">${escapeHtml(state.host)}:${escapeHtml(state.port)}</div></div>
    <div class="card"><div class="label">Bot Username</div><div class="value">${escapeHtml(state.username || '-')}</div></div>
    <div class="card"><div class="label">Server Version</div><div class="value">${escapeHtml(state.serverVersion || '-')} <span style="color:#94a3b8">(client ${escapeHtml(state.version || '-')})</span></div></div>
    <div class="card"><div class="label">Connected For</div><div class="value">${connected ? fmtDuration(Date.now() - state.connectedAt) : '-'}</div></div>
    <div class="card"><div class="label">Process Uptime</div><div class="value">${fmtDuration(Date.now() - state.startedAt)}</div></div>
    <div class="card"><div class="label">Reconnect Attempts</div><div class="value">${state.reconnectAttempts}</div></div>
    <div class="card"><div class="label">Last Disconnect</div><div class="value">${state.lastDisconnect ? escapeHtml(state.lastDisconnect.reason) : '-'}</div></div>
    <div class="card"><div class="label">Last Error</div><div class="value">${state.lastError ? escapeHtml(state.lastError) : '-'}</div></div>
  </div>
  <h2>Live Logs (auto-refresh 5s)</h2>
  <pre>${logsHtml || 'No logs yet.'}</pre>
</div>
</body>
</html>`);
});

const webServer = app.listen(PORT, '0.0.0.0', () => {
  log(`[Web] Dashboard listening on port ${PORT}`);
});

// Render free web services sleep after inactivity; ping ourselves to stay awake.
if (process.env.RENDER_EXTERNAL_URL) {
  const selfUrl = process.env.RENDER_EXTERNAL_URL.replace(/\/+$/, '') + '/health';
  const pingEvery = 5 * 60 * 1000;
  const keepAlive = setInterval(() => {
    fetch(selfUrl).then(r => r.text()).catch(() => {});
  }, pingEvery);
  if (keepAlive.unref) keepAlive.unref();
  log(`[KeepAlive] Self-ping enabled: ${selfUrl} every ${Math.round(pingEvery / 60000)} min`);
}

// ---------------------------------------------------------------------------
// Startup / shutdown
// ---------------------------------------------------------------------------
function validateConfig () {
  const problems = [];
  if (!config.server.ip || /YOUR[-_]?SERVER/i.test(config.server.ip)) problems.push('server.ip (or SERVER_HOST env)');
  if (!config['bot-account'].username || /^YOUR[-_]?BOT/i.test(config['bot-account'].username)) problems.push('bot-account.username (or BOT_USERNAME env)');
  if (problems.length) {
    console.error(`[Config] Missing/placeholder values: ${problems.join(', ')}`);
    console.error('[Config] Edit settings.json (or set environment variables) and restart.');
    process.exit(1);
  }
}

function shutdown (signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`[Bot] Received ${signal}, shutting down...`);
  clearBotTimers();
  if (reconnectTimer) clearTimeout(reconnectTimer);
  try { client?.close(); } catch (_) {}
  // Exit right away; closing NetherNet/WebRTC mid-handshake can throw async errors.
  setTimeout(() => process.exit(0), 100);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// Keep the bot alive if bedrock-protocol/NetherNet throws a stray error
// (e.g. "Connect timed out" after listeners were already removed on close).
process.on('uncaughtException', (err) => {
  const msg = err && err.message ? err.message : String(err);
  state.lastError = msg;
  log(`[Fatal] Uncaught: ${msg}`);
  if (shuttingDown) process.exit(0);
  if (!reconnectTimer) {
    state.connected = false;
    state.connectedAt = null;
    scheduleReconnect();
  }
});

validateConfig();
log(`[Bot] ${config.name || 'AFK Bot'} starting (server ${config.server.ip}:${config.server.port}, user ${config['bot-account'].username})`);
startBot().catch((err) => {
  const msg = err && err.message ? err.message : String(err);
  state.lastError = msg;
  log(`[Bot] Initial connection failed: ${msg}`);
  scheduleReconnect();
});
