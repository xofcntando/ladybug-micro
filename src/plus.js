/**
 * Ladybug Micro Plus (v1.8) - pause, per-chat overrides, health checks and backup.
 *
 * Sits outside the signed core so it ships without a release signature:
 *   const plus = require('ladybug-micro').plus;
 *   sock = plus.wrap(humanize.humanizeSocket(sock), sock);
 *   plus.onIncoming(sock, msg, info);   // instead of humanize.onIncoming
 *
 * State lives in the same settings file as the core (database/humanize.json):
 *   pausedUntil : ms timestamp - pacing is skipped until then (auto-resumes)
 *   chatModes   : { "<number or jid>": "fast" | "natural" | "off" }
 */
const h = require('./humanize');

const MINUTE = 60 * 1000;
const MAX_PAUSE_MIN = 24 * 60;

function state() {
  const s = h.settings();
  return {
    pausedUntil: Number(s.pausedUntil) || 0,
    chatModes: s.chatModes && typeof s.chatModes === 'object' ? s.chatModes : {},
  };
}

function isPaused(now = Date.now()) {
  return state().pausedUntil > now;
}

function pause(minutes = 60) {
  const m = Math.max(1, Math.min(MAX_PAUSE_MIN, Math.floor(Number(minutes) || 60)));
  const until = Date.now() + m * MINUTE;
  h.save({ pausedUntil: until });
  h.audit('pause', { minutes: m });
  return { pausedUntil: until, minutes: m };
}

function resume() {
  h.save({ pausedUntil: 0 });
  h.audit('resume', {});
  return { pausedUntil: 0 };
}

const keyOf = (target) => {
  const t = String(target || '').trim();
  if (/@(s\.whatsapp\.net|g\.us|lid)$/.test(t)) return t;
  return t.replace(/\D/g, '');
};

function chatOverride(jid, cfg = h.load()) {
  const map = (cfg && cfg.chatModes) || {};
  const raw = String(jid || '');
  if (map[raw]) return map[raw];
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (map[digits]) return map[digits];
  for (const [k, v] of Object.entries(map)) {
    const kd = k.replace(/\D/g, '');
    if (kd.length >= 6 && (digits === kd || digits.endsWith(kd))) return v;
  }
  return null;
}

function chatSet(target, mode) {
  const key = keyOf(target);
  if (!key) return { ok: false, error: 'Give a number or a jid, e.g. .micro chat 263771234567 off' };
  const cur = { ...state().chatModes };
  const m = String(mode || '').toLowerCase();
  if (m === 'reset' || m === 'default' || m === 'auto') delete cur[key];
  else if (['fast', 'natural', 'off'].includes(m)) cur[key] = m;
  else return { ok: false, error: 'Mode must be fast, natural, off or reset' };
  // drop any duplicate entry for the same number (jid vs digits)
  const digits = key.replace(/\D/g, '');
  for (const k of Object.keys(cur)) {
    if (k !== key && digits && k.replace(/\D/g, '') === digits) delete cur[k];
  }
  h.save({ chatModes: cur });
  h.audit('chat_mode', { key: digits ? digits.slice(-4) : key, mode: m });
  return { ok: true, key, mode: m === 'reset' || m === 'default' || m === 'auto' ? 'reset' : m };
}

function chatList() {
  return Object.entries(state().chatModes).map(([key, mode]) => ({ key, mode }));
}

/** Wrap a paced socket: when paused or the chat is off, send immediately (watermark still applied). */
function wrap(proxy, raw) {
  if (!proxy || typeof proxy.sendMessage !== 'function') return proxy;
  if (proxy.__microPlus) return proxy;
  const base = raw && typeof raw.sendMessage === 'function' ? raw : proxy;
  const wrapped = Object.create(proxy);
  wrapped.sendMessage = async (jid, content, options) => {
    const cfg = h.load();
    const paused = Number(cfg.pausedUntil || 0) > Date.now();
    const ov = chatOverride(jid, cfg);
    if (!paused && ov !== 'off') return proxy.sendMessage(jid, content, options);
    let payload = content;
    try { if (h.isEnabled()) payload = h.applyWatermark(content, cfg); } catch (_) { /* optional */ }
    return base.sendMessage(jid, payload, options);
  };
  Object.defineProperty(wrapped, '__microPlus', { value: true, enumerable: false });
  return wrapped;
}

/** Drop-in replacement for humanize.onIncoming that respects pause and per-chat off. */
function onIncoming(sock, msg, info = {}) {
  try {
    const jid = msg?.key?.remoteJid;
    const cfg = h.load();
    if (Number(cfg.pausedUntil || 0) > Date.now()) return true;
    if (jid && chatOverride(jid, cfg) === 'off') return true;
  } catch (_) { /* fall through to the core layer */ }
  return h.onIncoming(sock, msg, info);
}

/** Health check across the core, plus-layer and (if present) autopilot. */
function doctor(sock) {
  const s = h.settings();
  const warnings = [];
  const info = {};
  const paused = isPaused();
  info.paused = paused;
  info.pausedUntil = paused ? s.pausedUntil : 0;
  info.enabled = h.isEnabled();
  info.preset = s.preset;
  info.mode = s.mode;
  info.effectiveMode = h.effectiveMode(s);
  info.quietNow = h.inQuiet(s.quiet);
  info.open = h.isOpen(s.hours);
  info.chatOverrides = chatList();
  info.stats = h.getStats();
  if (paused) warnings.push(`Pacing is paused until ${new Date(s.pausedUntil).toISOString()} — replies go out immediately.`);
  if (!h.isEnabled()) warnings.push('Pacing is OFF (LADYBUG_HUMANIZE=0 or .human off).');
  if (!s.dedupe) warnings.push('Duplicate guard is off: a message delivered twice will run twice.');
  if (!s.audit) warnings.push('Audit trail is off.');
  if (!s.typing) warnings.push('Typing indicator is off.');
  if (s.preset === 'regulated' && s.limit > 10) warnings.push('Regulated preset flood limit is above 10.');
  const ap = sock && sock.autopilot;
  if (ap && typeof ap.doctor === 'function') {
    const d = ap.doctor();
    info.autopilot = d.info;
    for (const w of d.warnings || []) warnings.push(w);
  }
  return { ok: warnings.length === 0, warnings, info };
}

/** Export settings for backup (the salt is never included: h.settings() strips it). */
function exportSettings() {
  const s = h.settings();
  return { service: 'ladybug-micro', version: h.VERSION, exportedAt: new Date().toISOString(), settings: s };
}

/** Import a backup object or JSON string. Unknown keys are ignored by the core's enforce(). */
function importSettings(input) {
  let data = input;
  if (typeof input === 'string') {
    try { data = JSON.parse(input); } catch (_) { return { ok: false, error: 'Invalid JSON' }; }
  }
  const patch = data && typeof data === 'object' && data.settings && typeof data.settings === 'object' ? data.settings : data;
  if (!patch || typeof patch !== 'object') return { ok: false, error: 'Nothing to import' };
  const clean = { ...patch };
  delete clean.salt;
  delete clean.bornAt;
  const r = h.save(clean);
  if (r === false) return { ok: false, error: 'Could not save settings' };
  h.audit('import', { keys: Object.keys(clean).slice(0, 20) });
  return { ok: true, blocked: (r && r.blocked) || [], settings: h.settings() };
}

module.exports = {
  isPaused, pause, resume, chatSet, chatList, chatOverride,
  wrap, onIncoming, doctor, exportSettings, importSettings, MAX_PAUSE_MIN,
};
