/**
 * Ladybug Micro - standalone service.
 * Zero dependencies. Three jobs:
 *   1. /healthz for Render.
 *   2. A tiny pacing API any bot or site can call to behave like a person:
 *        POST /plan   {"text":"...", "mode":"fast|natural", "elapsedMs":0}
 *        -> {readDelayMs, typingMs, waitMs, presence}
 *      waitMs already subtracts elapsedMs (time the command already took),
 *      so it never adds latency on top of slow work.
 *   3. Micro OS: a browser desktop (/os) that shows and controls the bot through
 *      /api/status, /api/settings, /api/preset, /api/audit, /api/simulate,
 *      /api/mark-preview.
 * Set MICRO_TOKEN to require "Authorization: Bearer <token>" on /plan and the
 * control APIs.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const ROUTES = { '/os': '/os.html', '/os/': '/os.html' };

function serveStatic(req, res) {
  const raw = req.url.split('?')[0];
  const name = raw === '/' ? '/index.html' : (ROUTES[raw] || raw);
  const file = path.join(PUBLIC, path.normalize(name));
  if (!file.startsWith(PUBLIC) || !TYPES[path.extname(file)] || !fs.existsSync(file)) return false;
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)], 'cache-control': name.startsWith('/updates/') ? 'no-cache' : 'public, max-age=3600', 'access-control-allow-origin': '*' });
  fs.createReadStream(file).pipe(res);
  return true;
}
const h = require('./humanize');
const plus = require('./plus');
const searchEngine = require('./search');
const premiumMark = require('./premiummark');
const menuBuilder = require('./menu');
const webhooks = require('./webhooks');
const automations = require('./automations');
const mcp = require('./mcp');
const store = require('./store-supabase');
const till = require('./till');
const command = require('./command');

const PORT = process.env.PORT || 10000;
const TOKEN = process.env.MICRO_TOKEN || '';
const STARTED = Date.now();

const send = (res, code, body) => {
  const data = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
  res.end(data);
};
const authed = (req) => !TOKEN || req.headers.authorization === `Bearer ${TOKEN}`;
const emit = (event, data) => { webhooks.emit(event, data).catch(() => {}); };
const readJson = (req, cb) => {
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 64 * 1024) req.destroy(); });
  req.on('end', () => {
    try { cb(null, JSON.parse(raw || '{}')); } catch (_) { cb(new Error('invalid json')); }
  });
};

let tillStatusCache = { at: 0, chat: null, value: null };
async function tillStatus(chatId, force) {
  const chat = String(chatId || 'default');
  if (!force && tillStatusCache.value && tillStatusCache.chat === chat && Date.now() - tillStatusCache.at < 30000) {
    return tillStatusCache.value;
  }
  const value = await till.status(chat);
  tillStatusCache = { at: Date.now(), chat, value };
  return value;
}
function tillAlertAuthed(req) {
  const given = String(req.headers['x-till-secret'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || '').trim();
  const secret = String(process.env.TIL_ALERT_SECRET || '').trim();
  const token = String(process.env.MICRO_TOKEN || TOKEN || '').trim();
  if (!given) return false;
  if (secret && given === secret) return true;
  if (token && given === token) return true;
  return false;
}

function statusPayload() {
  const cfg = h.settings();
  const mark = h.renderMark(h.load());
  return {
    ok: true,
    service: 'ladybug-micro',
    version: h.VERSION,
    enabled: h.isEnabled(),
    mode: cfg.mode,
    effectiveMode: h.effectiveMode(cfg),
    preset: cfg.preset,
    quiet: cfg.quiet,
    quietNow: h.inQuiet(cfg.quiet),
    open: h.isOpen(cfg.hours),
    stats: h.getStats(),
    mark: { core: mark.core, display: mark.display },
    presets: Object.keys(h.PRESETS).map((k) => ({ id: k, label: h.PRESETS[k].label, lock: h.PRESETS[k].lock })),
    profiles: h.PROFILES,
    serverUptimeMs: Date.now() - STARTED,
    now: Date.now(),
    authRequired: !!TOKEN,
    paused: plus.isPaused(),
    pausedUntil: plus.isPaused() ? cfg.pausedUntil : 0,
    chatModes: plus.chatList(),
    doctor: plus.doctor().info,
    premiumMark: { enabled: !!cfg.pmEnabled, theme: cfg.pmTheme || null, display: premiumMark.render(cfg).display },
  };
}

async function handle(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' });
    return res.end();
  }
  if (req.method === 'HEAD') req.method = 'GET'; // uptime monitors and link previews use HEAD
  if (req.method === 'GET' && req.url.split('?')[0] !== '/healthz' && serveStatic(req, res)) return;
  if (req.method === 'GET' && req.url.split('?')[0] === '/healthz') {
    return send(res, 200, { ok: true, service: 'ladybug-micro', mode: h.settings().mode, enabled: h.isEnabled() });
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/stats') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return send(res, 200, { settings: h.settings(), stats: h.getStats() });
  }
  // Micro OS APIs
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/status') {
    return send(res, 200, statusPayload());
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/settings') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return send(res, 200, { settings: h.settings(), presets: h.PRESETS });
  }
  // Search engine APIs
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/search') {
    const u = new URL(req.url, 'http://x');
    const q = u.searchParams.get('q') || '';
    const type = u.searchParams.get('type') || 'all';
    const limit = Number(u.searchParams.get('limit')) || 12;
    const audit = h.recentAudit(50);
    const local = searchEngine.search(q, { type, limit, audit });
    const out = { ...local, types: ['all', 'command', 'setting', 'preset', 'feature', 'api', 'audit', 'doc'] };
    if (u.searchParams.get('web') === '1' && q.trim()) {
      out.web = await searchEngine.webSearch(q, { limit: Math.min(8, limit) });
    }
    return send(res, 200, out);
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/search/suggest') {
    const u = new URL(req.url, 'http://x');
    return send(res, 200, { suggestions: searchEngine.suggest(u.searchParams.get('q') || '') });
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/search/stats') {
    return send(res, 200, { ok: true, ...searchEngine.stats(h.recentAudit(50)) });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/search/docs') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = searchEngine.addDoc(body);
      if (!r.ok) return send(res, 400, { error: r.error });
      return send(res, 200, { ok: true, doc: r.doc, stats: searchEngine.stats() });
    });
  }
  if (req.method === 'DELETE' && req.url.split('?')[0] === '/api/search/docs') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    const u = new URL(req.url, 'http://x');
    let id = u.searchParams.get('id');
    if (!id) {
      return readJson(req, (err, body) => {
        if (err) return send(res, 400, { error: 'invalid json' });
        const r = searchEngine.removeDoc(body.id);
        if (!r.ok) return send(res, 404, { error: r.error });
        return send(res, 200, { ok: true, stats: searchEngine.stats() });
      });
    }
    const r = searchEngine.removeDoc(id);
    if (!r.ok) return send(res, 404, { error: r.error });
    return send(res, 200, { ok: true, stats: searchEngine.stats() });
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/websearch') {
    const u = new URL(req.url, 'http://x');
    const q = u.searchParams.get('q') || '';
    const limit = Number(u.searchParams.get('limit')) || 8;
    return searchEngine.webSearch(q, { limit }).then((r) => send(res, 200, r)).catch((e) => send(res, 500, { error: e.message }));
  }
  // Metrics + webhooks + automations
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/metrics') {
    const st = h.getStats();
    return send(res, 200, {
      ok: true, version: h.VERSION, enabled: h.isEnabled(), mode: h.settings().mode, preset: h.settings().preset,
      paused: plus.isPaused(), stats: st, search: searchEngine.stats(h.recentAudit(50)),
      webhooks: webhooks.list().length, automations: automations.load().length, webhookDeliveries: webhooks.recent(10).length,
      at: new Date().toISOString(),
    });
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/metrics') {
    const st = h.getStats();
    const lines = [
      '# HELP micro_up 1 when the service is up',
      '# TYPE micro_up gauge',
      'micro_up 1',
      '# TYPE micro_enabled gauge',
      `micro_enabled ${h.isEnabled() ? 1 : 0}`,
      '# TYPE micro_paused gauge',
      `micro_paused ${plus.isPaused() ? 1 : 0}`,
      '# TYPE micro_handled_total counter',
      `micro_handled_total ${st.handled || 0}`,
      '# TYPE micro_duplicates_total counter',
      `micro_duplicates_total ${st.duplicates || 0}`,
      '# TYPE micro_limited_total counter',
      `micro_limited_total ${st.limited || 0}`,
      '# TYPE micro_reads_total counter',
      `micro_reads_total ${st.reads || 0}`,
      '# TYPE micro_typed_total counter',
      `micro_typed_total ${st.typed || 0}`,
      '# TYPE micro_bursts_total counter',
      `micro_bursts_total ${st.bursts || 0}`,
      '# TYPE micro_avg_typing_ms gauge',
      `micro_avg_typing_ms ${st.avgTypingMs || 0}`,
      '# TYPE micro_uptime_seconds gauge',
      `micro_uptime_seconds ${Math.round((st.uptimeMs || 0) / 1000)}`,
      '',
    ].join('\n');
    res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    return res.end(lines);
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/webhooks') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return send(res, 200, { ok: true, events: webhooks.EVENTS, webhooks: webhooks.list(), deliveries: webhooks.recent(20) });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/webhooks') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = webhooks.add(body);
      if (!r.ok) return send(res, 400, { error: r.error });
      return send(res, 200, { ok: true, webhook: { ...r.webhook, secret: r.webhook.secret } });
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/webhooks/test') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      return webhooks.test(body.id).then((r) => send(res, 200, r));
    });
  }
  if (req.method === 'DELETE' && req.url.split('?')[0] === '/api/webhooks') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    const u = new URL(req.url, 'http://x');
    const r = webhooks.remove(u.searchParams.get('id') || '');
    if (!r.ok) return send(res, 404, { error: r.error });
    return send(res, 200, { ok: true, webhooks: webhooks.list() });
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/automations') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return send(res, 200, { ok: true, types: automations.TYPES, automations: automations.load() });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/automations') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = automations.add(body);
      if (!r.ok) return send(res, 400, { error: r.error });
      return send(res, 200, { ok: true, rule: r.rule, automations: automations.load() });
    });
  }
  if (req.method === 'DELETE' && req.url.split('?')[0] === '/api/automations') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    const u = new URL(req.url, 'http://x');
    const r = automations.remove(u.searchParams.get('id') || '');
    if (!r.ok) return send(res, 404, { error: r.error });
    return send(res, 200, { ok: true, automations: automations.load() });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/automations/run') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const rule = automations.load().find((r) => r.id === body.id);
      if (!rule) return send(res, 404, { error: 'not found' });
      try { automations.apply(rule); emit('automation.run', { id: rule.id, name: rule.name, type: rule.action.type }); return send(res, 200, { ok: true, rule }); }
      catch (e) { return send(res, 500, { error: e.message }); }
    });
  }
  // MCP servers
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/mcp') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return send(res, 200, { ok: true, servers: mcp.servers(), protocol: mcp.PROTOCOL });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/mcp/connect') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, async (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      try {
        if (!body.name) { const r = await mcp.connectAll({ timeoutMs: Number(body.timeoutMs) || 20000 }); return send(res, 200, { ok: true, results: r, servers: mcp.servers() }); }
        const r = await mcp.connect(body.name, { timeoutMs: Number(body.timeoutMs) || 20000 });
        return send(res, 200, { ok: true, result: r, servers: mcp.servers() });
      } catch (e) { return send(res, 500, { error: e.message, servers: mcp.servers() }); }
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/mcp/disconnect') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      if (!body.name) { mcp.disconnectAll(); return send(res, 200, { ok: true, servers: mcp.servers() }); }
      return send(res, 200, { ok: mcp.disconnect(body.name), servers: mcp.servers() });
    });
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/mcp/tools') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    const u = new URL(req.url, 'http://x');
    const name = u.searchParams.get('server');
    if (!name) return send(res, 400, { error: 'server query parameter required' });
    return mcp.tools(name).then((t) => send(res, 200, { ok: true, server: name, tools: t.map((x) => ({ name: x.name, description: x.description || '', inputSchema: x.inputSchema || null })) })).catch((e) => send(res, 500, { error: e.message }));
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/mcp/call') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, async (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      try {
        const res2 = await mcp.call(body.server, body.tool, body.arguments || {}, { timeoutMs: Number(body.timeoutMs) || 30000 });
        return send(res, 200, { ok: true, result: res2 });
      } catch (e) { return send(res, 500, { error: e.message }); }
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/mcp/config') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      if (!body || typeof body !== 'object' || !body.mcpServers || typeof body.mcpServers !== 'object') return send(res, 400, { error: 'expected { mcpServers: { name: { command, args } } }' });
      try { mcp.saveConfig(body); return send(res, 200, { ok: true, servers: mcp.servers() }); }
      catch (e) { return send(res, 500, { error: e.message }); }
    });
  }
  // Ntando Till integration
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/till/status') {
    const u = new URL(req.url, 'http://x');
    const chat = u.searchParams.get('chat') || 'default';
    const st = await tillStatus(chat, u.searchParams.get('force') === '1');
    return send(res, 200, { ok: st.ok, configured: st.configured, url: st.url, source: st.source || null, lastCheck: st.lastCheck || 0, error: st.error || null });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/till/link') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, async (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = till.link(body.chat || 'default', body.url, body.apiKey || body.api_key);
      if (!r.ok) return send(res, 400, { error: r.error });
      tillStatusCache = { at: 0, chat: null, value: null };
      return send(res, 200, { ok: true, url: r.url, status: await tillStatus(r.chat, true) });
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/till/unlink') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = till.unlink((body && body.chat) || 'default');
      if (!r.ok) return send(res, 404, { error: r.error });
      tillStatusCache = { at: 0, chat: null, value: null };
      return send(res, 200, { ok: true });
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/till/alert') {
    if (!tillAlertAuthed(req)) return send(res, 401, { error: 'unauthorized: send X-Till-Secret or Authorization Bearer with TIL_ALERT_SECRET / MICRO_TOKEN' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = till.queueAlert(body || {});
      if (!r.ok) return send(res, 400, { error: r.error });
      emit('till.alert', { id: r.alert.id, type: r.alert.type, chatJid: r.alert.chatJid, text: r.alert.text });
      return send(res, 200, {
        ok: true, queued: true, alert: r.alert,
        delivery: 'queued',
        note: 'Micro has no direct WhatsApp sender. The alert is queued (GET /api/till/alerts) and emitted as the till.alert webhook event for a bot to deliver to chatJid.',
      });
    });
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/till/alerts') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    const u = new URL(req.url, 'http://x');
    return send(res, 200, { ok: true, alerts: till.listAlerts(u.searchParams.get('after') || null) });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/command') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, async (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const name = String((body && body.command) || '').replace(/^\./, '').toLowerCase();
      const args = Array.isArray(body.args) ? body.args.map(String) : String(body.text || '').trim().split(/\s+/).filter(Boolean);
      const replies = [];
      const extra = { from: (body && body.chat) || 'default', isOwner: body && body.isOwner === true, reply: async (t) => { replies.push(String(t)); return t; } };
      try {
        if (name === 'till') await command.till.execute(null, {}, args, extra);
        else if (name === 'human' || !name) await command.execute(null, {}, args, extra);
        else return send(res, 404, { error: 'unknown command' });
      } catch (e) { return send(res, 500, { error: e.message }); }
      return send(res, 200, { ok: true, command: name || 'human', replies, reply: replies.join('\n\n') });
    });
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/doctor') {
    return send(res, 200, plus.doctor());
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/pause') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const minutes = Number(body.minutes);
      const r = minutes > 0 ? plus.pause(minutes) : plus.resume();
      emit(minutes > 0 ? 'pause' : 'resume', { minutes: minutes || 0, pausedUntil: r.pausedUntil || 0 });
      return send(res, 200, { ok: true, ...r, status: statusPayload() });
    });
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/export') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return send(res, 200, plus.exportSettings());
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/import') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = plus.importSettings(body);
      if (!r.ok) return send(res, 400, { error: r.error });
      return send(res, 200, { ok: true, blocked: r.blocked, settings: r.settings, status: statusPayload() });
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/chat-mode') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = plus.chatSet(body.chat, body.mode);
      if (!r.ok) return send(res, 400, { error: r.error });
      emit('chat.mode', { key: r.key, mode: r.mode });
      return send(res, 200, { ok: true, ...r, chatModes: plus.chatList(), status: statusPayload() });
    });
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/audit') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    const u = new URL(req.url, 'http://x');
    return send(res, 200, { events: h.recentAudit(Number(u.searchParams.get('n')) || 25) });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/settings') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = h.save(body);
      if (r === false) return send(res, 500, { error: 'could not save settings' });
      emit('settings.change', { keys: Object.keys(body || {}), blocked: (r && r.blocked) || [] });
      if (body && ('pmEnabled' in body || 'pmTheme' in body || 'watermark' in body)) emit('watermark', { theme: h.settings().pmTheme, enabled: h.settings().pmEnabled });
      return send(res, 200, { ok: true, blocked: r.blocked || [], settings: h.settings(), status: statusPayload() });
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/preset') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = h.applyPreset(body.preset);
      if (r === false) return send(res, 400, { error: 'unknown preset' });
      emit('preset.change', { preset: body.preset });
      return send(res, 200, { ok: true, blocked: r.blocked || [], settings: h.settings(), status: statusPayload() });
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/mark-preview') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const cfg = { ...h.load(), ...(body.patch || body || {}) };
      const mark = h.renderMark(cfg);
      const pm = premiumMark.render(cfg);
      const pmCfg = premiumMark.cfgOf(cfg);
      return send(res, 200, {
        core: mark.core, display: mark.display, style: cfg.markStyle, pos: cfg.markPos, sub: cfg.markSub, link: cfg.link, time: cfg.markTime, invisible: cfg.markInvisible,
        premium: {
          enabled: !!cfg.pmEnabled, theme: pmCfg.pmTheme, title: pm.title, display: pm.display,
          tagline: pm.tagline, signature: pm.signature, divider: pm.divider, badge: pmCfg.pmBadge,
          emoji: pmCfg.pmEmoji, font: pmCfg.pmFont, frame: pmCfg.pmFrame, verify: pmCfg.pmVerify,
          cardBody: premiumMark.cardBody(pm, pmCfg), fit: premiumMark.lint(cfg),
          time: pmCfg.pmTime, date: pmCfg.pmDate, upper: pmCfg.pmUpper, bold: pmCfg.pmBold,
        },
        themes: Object.keys(premiumMark.THEMES), fonts: premiumMark.FONTS, frames: premiumMark.FRAMES, dividers: premiumMark.DIVIDERS,
      });
    });
  }
  // Public, stateless: the premium menu built from the bundled command index (the website demo).
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/menu') {
    const u = new URL(req.url, 'http://x');
    let list = [];
    try { list = menuBuilder.fromList(JSON.parse(fs.readFileSync(path.join(PUBLIC, 'commands.json'), 'utf8'))); } catch (_) { /* empty index */ }
    const themeName = String(u.searchParams.get('theme') || 'ntandomods').toLowerCase();
    const cfg = premiumMark.THEMES[themeName] ? premiumMark.theme(themeName) : premiumMark.theme('ntandomods');
    const out = menuBuilder.build({ commands: list, query: String(u.searchParams.get('q') || '').slice(0, 60), user: String(u.searchParams.get('user') || '').slice(0, 20), isOwner: false, prefix: '.', command: 'micromenu', cfg });
    return send(res, 200, { ...out, theme: themeName, widest: menuBuilder.widest(out.pages), categories: menuBuilder.categoriesOf(list.filter((c) => !c.ownerOnly)).map((c) => ({ key: c.key, emoji: c.emoji, count: c.commands.length })) });
  }
  // Public, stateless: measure and fit a piece of text. Nothing is stored, no settings are read.
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/fit') {
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const text = String((body && body.text) || '').slice(0, 4000);
      const rule = Math.min(40, Math.max(4, Math.floor(Number(body && body.rule)) || 18));
      const max = Math.min(60, Math.max(16, Math.floor(Number(body && body.maxWidth)) || 34));
      const fitted = premiumMark.autofit(text, rule);
      const lines = fitted.split('\n').map((l) => ({ text: l, width: premiumMark.width(l), over: premiumMark.width(l) > max + 8 }));
      return send(res, 200, {
        input: text, fitted, changed: fitted !== text, rule, maxWidth: max,
        saved: [...text].length - [...fitted].length, lines,
      });
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/mark-theme') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const name = String(body.theme || '').toLowerCase();
      if (!premiumMark.THEMES[name]) return send(res, 400, { error: 'unknown theme', themes: Object.keys(premiumMark.THEMES) });
      const patch = premiumMark.theme(name, body.patch || {});
      const r = h.save(patch);
      if (r === false) return send(res, 500, { error: 'could not save settings' });
      return send(res, 200, { ok: true, theme: name, blocked: (r && r.blocked) || [], settings: h.settings(), premium: premiumMark.render(h.load()), status: statusPayload() });
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/simulate') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, b) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const cfg = h.settings();
      const mode = h.PROFILES[b.mode] ? b.mode : h.effectiveMode(cfg);
      const text = String(b.text || '');
      const elapsed = Math.max(0, Number(b.elapsedMs) || 0);
      const profile = h.PROFILES[mode] || h.PROFILES.fast;
      const readDelayMs = h.readDelay(mode);
      const typingMs = h.typingTarget(text, mode, 1);
      const waitMs = Math.max(0, typingMs - elapsed);
      // optional burst simulation using current settings
      const chunks = (b.split && cfg.split) ? (h.splitText(text, cfg) || [text]) : [text];
      const parts = chunks.map((t) => {
        const target = h.typingTarget(t, mode, 1);
        return { text: t, chars: t.length, typingMs: target, waitMs: Math.max(0, target - elapsed) };
      });
      return send(res, 200, {
        mode, presence: 'composing', readDelayMs, typingMs, waitMs,
        profile, think: !!cfg.think, thinkThresholdMs: 1500,
        chunks: parts, totalTypingMs: parts.reduce((a, p) => a + p.typingMs, 0),
        gapMs: profile.gap, split: !!(b.split && cfg.split),
        quietNow: h.inQuiet(cfg.quiet), open: h.isOpen(cfg.hours),
      });
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/plan') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, b) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const mode = h.PROFILES[b.mode] ? b.mode : (h.inQuiet(h.settings().quiet) ? 'natural' : h.settings().mode);
      const typingMs = h.typingTarget(String(b.text || ''), mode);
      const elapsed = Math.max(0, Number(b.elapsedMs) || 0);
      return send(res, 200, {
        mode,
        presence: 'composing',
        readDelayMs: h.readDelay(mode),
        typingMs,
        waitMs: Math.max(0, typingMs - elapsed),
      });
    });
  }
  send(res, 404, { error: 'not found' });
}

async function start() {
  if (store.isConfigured()) {
    const ok = await store.init();
    h.attachStore(store.humanizeAdapter());
    const flush = () => {
      try {
        const snap = h._storeSnapshot();
        store.saveStats(snap.stats);
        store.saveGuards(snap.guards);
      } catch (_) { /* persistence must never stop the service */ }
    };
    const timer = setInterval(flush, 5000);
    if (timer.unref) timer.unref();
    const shutdown = () => { flush(); store.flush().finally(() => process.exit(0)); };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
    console.log('ladybug-micro storage: supabase' + (ok ? '' : ' (init failed; check migration and credentials)'));
  } else {
    console.log('ladybug-micro storage: local files (SUPABASE_URL/SUPABASE_SECRET_KEY not set)');
  }
  automations.start();
  http.createServer(handle).listen(PORT, '0.0.0.0', () => console.log(`ladybug-micro on :${PORT}`));
}

if (require.main === module) start();
module.exports = { handle, start, safeSend: require('./safeSend'), messageParse: require('./messageParse') };
