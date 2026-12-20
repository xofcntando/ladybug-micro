/**
 * Ladybug Micro automations (v2.1) - timed actions on a schedule.
 *
 * A rule is { id, name, enabled, at: "HH:MM", days: [1..7], action: { type, value, minutes } }
 *   type: pause (minutes) | resume | mode (fast|natural) | preset (advanced|personal|business|regulated) | chatMode (chat + mode)
 * The tick runs every 30 s from server.js and applies each due rule once per day.
 * Rules live in data/automations.json.
 */
const fs = require('fs');
const path = require('path');
const h = require('./humanize');
const plus = require('./plus');
const store = require('./store-supabase');

const DATA_DIR = process.env.MICRO_DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'automations.json');
const TYPES = ['pause', 'resume', 'mode', 'preset', 'chatMode'];
let timer = null;
const lastRun = new Map(); // ruleId -> YYYY-MM-DD

function load() {
  if (store.isConfigured()) { const d = store.getDoc('automations'); return Array.isArray(d) ? d : []; }
  try { const l = JSON.parse(fs.readFileSync(FILE, 'utf8')); return Array.isArray(l) ? l : []; } catch (_) { return []; }
}
function save(list) {
  if (store.isConfigured()) return store.saveDoc('automations', list);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, FILE);
    return true;
  } catch (_) { return false; }
}
const normDays = (d) => {
  if (!Array.isArray(d) || !d.length) return [1, 2, 3, 4, 5, 6, 7];
  const out = [...new Set(d.map(Number).filter((n) => n >= 1 && n <= 7))].sort();
  return out.length ? out : [1, 2, 3, 4, 5, 6, 7];
};
const okTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || ''));

function add(rule) {
  if (!rule || typeof rule !== 'object') return { ok: false, error: 'body required' };
  if (!okTime(rule.at)) return { ok: false, error: 'at must be HH:MM (24h)' };
  const action = rule.action || {};
  if (!TYPES.includes(action.type)) return { ok: false, error: 'action.type must be one of ' + TYPES.join(', ') };
  const list = load();
  const entry = {
    id: String(rule.id || ('au-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6))).slice(0, 60),
    name: String(rule.name || (action.type + ' at ' + rule.at)).slice(0, 80),
    enabled: rule.enabled !== false,
    at: rule.at,
    days: normDays(rule.days),
    action: {
      type: action.type,
      value: action.value == null ? undefined : String(action.value).slice(0, 120),
      minutes: action.minutes == null ? undefined : Math.max(1, Math.min(1440, Number(action.minutes) || 60)),
    },
    createdAt: Date.now(),
  };
  if (action.type === 'preset' && !['advanced', 'personal', 'business', 'regulated'].includes(entry.action.value)) return { ok: false, error: 'preset value must be advanced, personal, business or regulated' };
  if (action.type === 'mode' && !['fast', 'natural'].includes(entry.action.value)) return { ok: false, error: 'mode value must be fast or natural' };
  if (action.type === 'chatMode' && (!entry.action.value || !/^(fast|natural|off|reset)$/.test(entry.action.value) || !action.chat)) return { ok: false, error: 'chatMode needs chat and value fast|natural|off|reset' };
  if (action.type === 'chatMode') entry.action.chat = String(action.chat).slice(0, 80);
  const i = list.findIndex((x) => x.id === entry.id);
  if (i >= 0) list[i] = entry; else list.push(entry);
  if (list.length > 100) list.shift();
  if (!save(list)) return { ok: false, error: 'could not save automations' };
  return { ok: true, rule: entry };
}

function remove(id) {
  const list = load();
  const next = list.filter((x) => x.id !== String(id));
  if (next.length === list.length) return { ok: false, error: 'not found' };
  save(next);
  lastRun.delete(String(id));
  return { ok: true };
}

function setEnabled(id, enabled) {
  const list = load();
  const rule = list.find((x) => x.id === String(id));
  if (!rule) return { ok: false, error: 'not found' };
  rule.enabled = !!enabled;
  save(list);
  return { ok: true, rule };
}

function apply(rule) {
  const a = rule.action || {};
  let result = null;
  if (a.type === 'pause') result = plus.pause(a.minutes || 60);
  else if (a.type === 'resume') result = plus.resume();
  else if (a.type === 'mode') result = h.save({ mode: a.value });
  else if (a.type === 'preset') result = h.applyPreset(a.value);
  else if (a.type === 'chatMode') result = plus.chatSet(a.chat, a.value);
  try { h.audit('automation', { id: rule.id, type: a.type }); } catch (_) {}
  return result;
}

function due(rule, date = new Date()) {
  if (!rule || !rule.enabled) return false;
  const day = date.getDay() === 0 ? 7 : date.getDay();
  if (!normDays(rule.days).includes(day)) return false;
  const now = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (now !== rule.at) return false;
  const stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  if (lastRun.get(rule.id) === stamp) return false;
  lastRun.set(rule.id, stamp);
  return true;
}

/** Run every due rule for `date`. Returns the rules that fired. */
function tick(date = new Date()) {
  const fired = [];
  for (const rule of load()) {
    if (!due(rule, date)) continue;
    try { apply(rule); fired.push(rule); } catch (e) { fired.push({ ...rule, error: e.message }); }
  }
  return fired;
}

function start() {
  if (timer) return timer;
  timer = setInterval(() => {
    try { tick(new Date()); } catch (_) { /* never crash the service */ }
  }, 30000);
  if (timer.unref) timer.unref();
  return timer;
}
function stop() { if (timer) { clearInterval(timer); timer = null; } }

module.exports = { TYPES, load, add, remove, setEnabled, tick, due, apply, start, stop };
