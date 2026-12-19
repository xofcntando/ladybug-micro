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

const PORT = process.env.PORT || 10000;
const TOKEN = process.env.MICRO_TOKEN || '';
const STARTED = Date.now();

const send = (res, code, body) => {
  const data = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
  res.end(data);
};
const authed = (req) => !TOKEN || req.headers.authorization === `Bearer ${TOKEN}`;
const readJson = (req, cb) => {
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 64 * 1024) req.destroy(); });
  req.on('end', () => {
    try { cb(null, JSON.parse(raw || '{}')); } catch (_) { cb(new Error('invalid json')); }
  });
};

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
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/doctor') {
    return send(res, 200, plus.doctor());
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/pause') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const minutes = Number(body.minutes);
      const r = minutes > 0 ? plus.pause(minutes) : plus.resume();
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
      return send(res, 200, { ok: true, blocked: r.blocked || [], settings: h.settings(), status: statusPayload() });
    });
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/api/preset') {
    if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
    return readJson(req, (err, body) => {
      if (err) return send(res, 400, { error: 'invalid json' });
      const r = h.applyPreset(body.preset);
      if (r === false) return send(res, 400, { error: 'unknown preset' });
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
          time: pmCfg.pmTime, date: pmCfg.pmDate, upper: pmCfg.pmUpper, bold: pmCfg.pmBold,
        },
        themes: Object.keys(premiumMark.THEMES), fonts: premiumMark.FONTS, frames: premiumMark.FRAMES, dividers: premiumMark.DIVIDERS,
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

if (require.main === module) {
  http.createServer(handle).listen(PORT, '0.0.0.0', () => console.log(`ladybug-micro on :${PORT}`));
}
module.exports = { handle };
