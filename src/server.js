/**
 * Ladybug Micro - standalone service.
 * Zero dependencies. Two jobs:
 *   1. /healthz for Render.
 *   2. A tiny pacing API any bot or site can call to behave like a person:
 *        POST /plan   {"text":"...", "mode":"fast|natural", "elapsedMs":0}
 *        -> {readDelayMs, typingMs, waitMs, presence}
 *      waitMs already subtracts elapsedMs (time the command already took),
 *      so it never adds latency on top of slow work.
 * Set MICRO_TOKEN to require "Authorization: Bearer <token>" on /plan.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.js': 'application/javascript; charset=utf-8' };

function serveStatic(req, res) {
  const name = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const file = path.join(PUBLIC, path.normalize(name));
  if (!file.startsWith(PUBLIC) || !TYPES[path.extname(file)] || !fs.existsSync(file)) return false;
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)], 'cache-control': name.startsWith('/updates/') ? 'no-cache' : 'public, max-age=3600', 'access-control-allow-origin': '*' });
  fs.createReadStream(file).pipe(res);
  return true;
}
const h = require('./humanize');

const PORT = process.env.PORT || 10000;
const TOKEN = process.env.MICRO_TOKEN || '';

const send = (res, code, body) => {
  const data = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(data);
};

function handle(req, res) {
  if (req.method === 'HEAD') req.method = 'GET'; // uptime monitors and link previews use HEAD
  if (req.method === 'GET' && req.url !== '/healthz' && serveStatic(req, res)) return;
  if (req.method === 'GET' && req.url === '/healthz') {
    return send(res, 200, { ok: true, service: 'ladybug-micro', mode: h.settings().mode, enabled: h.isEnabled() });
  }
  if (req.method === 'GET' && req.url === '/stats') {
    if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { error: 'unauthorized' });
    return send(res, 200, { settings: h.settings(), stats: h.getStats() });
  }
  if (req.method === 'POST' && req.url === '/plan') {
    if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { error: 'unauthorized' });
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 64 * 1024) req.destroy(); });
    req.on('end', () => {
      let b;
      try { b = JSON.parse(raw || '{}'); } catch (_) { return send(res, 400, { error: 'invalid json' }); }
      const mode = h.PROFILES[b.mode] ? b.mode : (h.inQuiet(h.settings().quiet) ? 'natural' : h.settings().mode);
      const typingMs = h.typingTarget(String(b.text || ''), mode);
      const elapsed = Math.max(0, Number(b.elapsedMs) || 0);
      send(res, 200, {
        mode,
        presence: 'composing',
        readDelayMs: h.readDelay(mode),
        typingMs,
        waitMs: Math.max(0, typingMs - elapsed),
      });
    });
    return;
  }
  send(res, 404, { error: 'not found' });
}

if (require.main === module) {
  http.createServer(handle).listen(PORT, '0.0.0.0', () => console.log(`ladybug-micro on :${PORT}`));
}
module.exports = { handle };
