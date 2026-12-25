/**
 * Ladybug Micro webhooks (v2.1) - notify external services when Micro changes.
 *
 * A webhook is { id, url, events, secret, enabled }. Events:
 *   settings.change, preset.change, pause, resume, chat.mode, watermark, automation.run, test
 *
 * Deliveries are POSTed as JSON with:
 *   X-Micro-Event: <event>
 *   X-Micro-Signature: sha256=<hmac hex of body with the webhook secret>
 *   User-Agent: LadybugMicro/2.1
 * Failed deliveries retry twice with a short backoff; the last 50 results are kept in memory.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const store = require('./store-supabase');

const DATA_DIR = process.env.MICRO_DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'webhooks.json');
const EVENTS = ['settings.change', 'preset.change', 'pause', 'resume', 'chat.mode', 'watermark', 'automation.run', 'till.alert', 'test'];

const deliveries = [];
let seq = 0;

function load() {
  if (store.isConfigured()) { const d = store.getDoc('webhooks'); return Array.isArray(d) ? d : []; }
  try {
    const list = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch (_) { return []; }
}
function save(list) {
  if (store.isConfigured()) return store.saveDoc('webhooks', list);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, FILE);
    return true;
  } catch (_) { return false; }
}
const okUrl = (u) => /^https?:\/\//i.test(String(u || '')) && !/localhost|127\.0\.0\.1/i.test(String(u)) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(String(u || ''));

function add(wh) {
  if (!wh || typeof wh !== 'object') return { ok: false, error: 'body required' };
  if (!/^https?:\/\//i.test(String(wh.url || ''))) return { ok: false, error: 'url must start with http:// or https://' };
  const events = Array.isArray(wh.events) && wh.events.length ? wh.events.filter((e) => EVENTS.includes(e)) : ['*'];
  const list = load();
  const entry = {
    id: String(wh.id || ('wh-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6))).slice(0, 60),
    url: String(wh.url).slice(0, 600),
    events: events.length ? events : ['*'],
    secret: String(wh.secret || crypto.randomBytes(16).toString('hex')).slice(0, 120),
    enabled: wh.enabled !== false,
    createdAt: Date.now(),
  };
  const i = list.findIndex((x) => x.id === entry.id);
  if (i >= 0) list[i] = entry; else list.push(entry);
  if (list.length > 50) list.shift();
  if (!save(list)) return { ok: false, error: 'could not save webhooks' };
  return { ok: true, webhook: entry };
}

function remove(id) {
  const list = load();
  const next = list.filter((x) => x.id !== String(id));
  if (next.length === list.length) return { ok: false, error: 'not found' };
  save(next);
  return { ok: true };
}

function setEnabled(id, enabled) {
  const list = load();
  const wh = list.find((x) => x.id === String(id));
  if (!wh) return { ok: false, error: 'not found' };
  wh.enabled = !!enabled;
  save(list);
  return { ok: true, webhook: wh };
}

function sign(body, secret) {
  return 'sha256=' + crypto.createHmac('sha256', String(secret || '')).update(body).digest('hex');
}

function post(url, body, headers, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (_) { return reject(new Error('bad url')); }
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode || 0));
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Deliver one event to all matching enabled webhooks. Returns delivery records. */
async function emit(event, data = {}, opts = {}) {
  const list = load().filter((w) => w.enabled && (w.events.includes('*') || w.events.includes(event)));
  const results = [];
  for (const wh of list) {
    const payload = { event, at: new Date().toISOString(), data };
    const body = JSON.stringify(payload);
    const headers = { 'user-agent': 'LadybugMicro/2.1', 'x-micro-event': event, 'x-micro-signature': sign(body, wh.secret) };
    let status = 0, error = null;
    const tries = opts.retries === undefined ? 2 : opts.retries;
    for (let t = 0; t <= tries; t++) {
      try {
        status = await post(wh.url, body, headers, opts.timeoutMs || 5000);
        if (status >= 200 && status < 300) { error = null; break; }
        error = 'HTTP ' + status;
      } catch (e) { error = e.message || 'delivery failed'; }
      if (t < tries) await sleep(200 * (t + 1));
    }
    const rec = { id: ++seq, webhookId: wh.id, event, url: wh.url, status, ok: !error, error, at: Date.now() };
    deliveries.push(rec);
    if (deliveries.length > 50) deliveries.shift();
    results.push(rec);
  }
  return results;
}

function recent(n = 20) { return deliveries.slice(-Math.max(1, Math.min(50, n))); }
function list() { return load().map((w) => ({ ...w, secret: w.secret ? '••••' + w.secret.slice(-4) : '' })); }

async function test(id) {
  const wh = load().find((x) => x.id === String(id));
  if (!wh) return { ok: false, error: 'not found' };
  const payload = { event: 'test', at: new Date().toISOString(), data: { message: 'Micro webhook test' } };
  const body = JSON.stringify(payload);
  const headers = { 'user-agent': 'LadybugMicro/2.1', 'x-micro-event': 'test', 'x-micro-signature': sign(body, wh.secret) };
  try {
    const status = await post(wh.url, body, headers, 5000);
    const rec = { id: ++seq, webhookId: wh.id, event: 'test', url: wh.url, status, ok: status >= 200 && status < 300, error: status >= 200 && status < 300 ? null : 'HTTP ' + status, at: Date.now() };
    deliveries.push(rec); if (deliveries.length > 50) deliveries.shift();
    return { ok: rec.ok, status, delivery: rec };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

module.exports = { EVENTS, list, add, remove, setEnabled, emit, test, recent, sign, load };
