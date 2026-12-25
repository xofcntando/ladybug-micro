/**
 * Ladybug Micro daily owner report (v2.6)
 *
 * Once a day the bot messages the owner's own chat ("Message yourself") with yesterday's numbers:
 * messages sent, chats reached, failed sends, commands run, the busiest hour, the top commands and a
 * simple ban-risk level with the reasons. It only counts, it never stores message text or phone numbers
 * (chats are kept as short one-way hashes).
 *
 * Settings (in humanize.json, unknown keys are preserved by the core):
 *   rpEnabled (bool, default false)   rpHour (0-23, default 8)   rpMinute (0-59, default 0)
 *   rpTz (IANA zone, default Africa/Harare)   rpTo (optional jid, default: the bot's own number)
 *   rpLastDay (internal: the day a report was last sent)
 *
 * Commands: .micro report on|off|now|time HH:MM|tz <Zone>|status
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const h = require('./humanize');

const DIR = process.env.MICRO_DATA_DIR || path.join(__dirname, '../data');
const FILE = path.join(DIR, 'report-days.json');
const KEEP_DAYS = 8;
const DEFAULT_TZ = 'Africa/Harare';

// Ban-risk thresholds (per day). Medium and high are deliberately conservative for a personal number.
const LIMITS = {
  sends: [600, 1500],
  chats: [60, 150],
  failRate: [0.05, 0.15],
  peakHour: [80, 150],
};

let days = {};
let dirty = false;
let loaded = false;
let timer = null;
let selfJid = '';

const pad = (n) => String(n).padStart(2, '0');

function cfgOf(cfg = h.load()) {
  const c = cfg || {};
  const hour = Number(c.rpHour);
  const minute = Number(c.rpMinute);
  return {
    enabled: c.rpEnabled === true,
    hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 8,
    minute: Number.isInteger(minute) && minute >= 0 && minute <= 59 ? minute : 0,
    tz: validTz(c.rpTz) ? c.rpTz : DEFAULT_TZ,
    to: typeof c.rpTo === 'string' ? c.rpTo : '',
    lastDay: typeof c.rpLastDay === 'string' ? c.rpLastDay : '',
  };
}

function validTz(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return true; } catch (_) { return false; }
}

/** Wall-clock parts of a moment in a time zone. */
function parts(date, tz) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const o = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  const hour = Number(o.hour) % 24;
  return { day: `${o.year}-${o.month}-${o.day}`, hour, minute: Number(o.minute) };
}

function dayBefore(day) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function blank() {
  return { sends: 0, failed: 0, errors: 0, commands: 0, chats: [], hours: new Array(24).fill(0), top: {} };
}

function load() {
  if (loaded) return;
  loaded = true;
  try { days = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch (_) { days = {}; }
}

function flush() {
  if (!dirty) return;
  dirty = false;
  try {
    if (!fs.existsSync(DIR)) fs.mkdirSync(DIR, { recursive: true });
    const keys = Object.keys(days).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete days[k];
    fs.writeFileSync(FILE, JSON.stringify(days));
  } catch (_) { /* read-only disk: counters stay in memory */ }
}

function today(cfg) {
  load();
  const c = cfgOf(cfg);
  const p = parts(new Date(), c.tz);
  if (!days[p.day]) days[p.day] = blank();
  return { rec: days[p.day], p };
}

const hash = (jid) => crypto.createHash('sha1').update(String(jid)).digest('hex').slice(0, 10);
const isSelf = (jid) => !!selfJid && String(jid).split('@')[0].split(':')[0] === selfJid.split('@')[0].split(':')[0];
const skip = (jid) => typeof jid !== 'string' || jid.includes('@broadcast') || jid.includes('@newsletter') || jid === 'status@broadcast';

function noteSend(jid, ok = true) {
  try {
    if (skip(jid) || isSelf(jid)) return;
    const { rec, p } = today();
    if (ok) {
      rec.sends++;
      rec.hours[p.hour]++;
      const k = hash(jid);
      if (!rec.chats.includes(k)) rec.chats.push(k);
    } else rec.failed++;
    dirty = true;
  } catch (_) { /* counting must never break a send */ }
}

function noteCommand(name) {
  try {
    const n = String(name || '').replace(/^[^a-z0-9]+/i, '').toLowerCase().slice(0, 24);
    if (!n) return;
    const { rec } = today();
    rec.commands++;
    rec.top[n] = (rec.top[n] || 0) + 1;
    dirty = true;
  } catch (_) { /* ignore */ }
}

function noteError() {
  try { today().rec.errors++; dirty = true; } catch (_) { /* ignore */ }
}

/** Risk level + reasons for one day record. */
function risk(rec, cfg = h.load()) {
  let level = 0;
  const why = [];
  const bump = (v, [med, high], label) => {
    if (v >= high) { level = Math.max(level, 2); why.push(`${label} is very high`); }
    else if (v >= med) { level = Math.max(level, 1); why.push(`${label} is high`); }
  };
  const attempts = rec.sends + rec.failed;
  bump(rec.sends, LIMITS.sends, `Messages sent (${rec.sends})`);
  bump(rec.chats.length, LIMITS.chats, `Chats reached (${rec.chats.length})`);
  bump(Math.max(0, ...rec.hours), LIMITS.peakHour, `Busiest hour (${Math.max(0, ...rec.hours)} msgs)`);
  if (attempts >= 10) bump(rec.failed / attempts, LIMITS.failRate, `Failed sends (${Math.round((rec.failed / attempts) * 100)}%)`);
  try {
    if (h.settings && h.settings().enabled === false) { level = Math.max(level, 1); why.push('Human-like pacing is off'); }
  } catch (_) { /* ignore */ }
  void cfg;
  return { level: ['Low', 'Medium', 'High'][level], icon: ['\ud83d\udfe2', '\ud83d\udfe1', '\ud83d\udd34'][level], why };
}

/** Build the report text for a given day (default: yesterday in the owner's zone). */
function build(cfg = h.load(), forDay) {
  load();
  const c = cfgOf(cfg);
  const now = parts(new Date(), c.tz);
  const day = forDay || dayBefore(now.day);
  const rec = days[day] || blank();
  const prev = days[dayBefore(day)];
  const peak = Math.max(0, ...rec.hours);
  const peakAt = rec.hours.indexOf(peak);
  const top = Object.entries(rec.top).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, v]) => `.${n} \u00d7${v}`).join('  \u00b7  ');
  const r = risk(rec, cfg);
  const d = new Date(`${day}T12:00:00Z`);
  const label = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const attempts = rec.sends + rec.failed;
  const lines = [
    `\ud83d\udcca *Ladybug daily report* \u00b7 ${label}`,
    '',
    `\u2709\ufe0f Messages sent: *${rec.sends}*${prev && prev.sends ? ` (${rec.sends >= prev.sends ? '+' : '-'}${Math.abs(rec.sends - prev.sends)} vs day before)` : ''}`,
    `\ud83d\udc65 Chats reached: *${rec.chats.length}*`,
    `\u26a0\ufe0f Failed sends: *${rec.failed}*${attempts ? ` (${Math.round((rec.failed / attempts) * 100)}%)` : ''}`,
    `\u2699\ufe0f Commands run: *${rec.commands}*${rec.errors ? ` \u00b7 errors: *${rec.errors}*` : ''}`,
  ];
  if (peak) lines.push(`\u23f0 Busiest hour: *${pad(peakAt)}:00* (${peak} msgs)`);
  if (top) lines.push('', `\ud83c\udfc6 Top commands: ${top}`);
  lines.push('', `${r.icon} Ban risk: *${r.level}*`);
  for (const w of r.why) lines.push(`  \u2022 ${w}`);
  if (r.level === 'Low' && !rec.sends && !rec.commands) lines.push('  \u2022 No activity recorded for that day.');
  if (r.level !== 'Low') lines.push('', '_Tip: slow down bulk sends, space them across the day, and avoid messaging many new chats at once._');
  return lines.join('\n');
}

function ownerJid(sock, cfg) {
  const c = cfgOf(cfg);
  if (c.to) return c.to;
  const id = sock && sock.user && (sock.user.id || sock.user.jid);
  if (!id) return '';
  const num = String(id).split('@')[0].split(':')[0];
  return num ? `${num}@s.whatsapp.net` : '';
}

/** Send the report if it is due. Safe to call often; sends at most once per day. */
async function maybeSend(sock, send) {
  const cfg = h.load();
  const c = cfgOf(cfg);
  if (!c.enabled) return false;
  const p = parts(new Date(), c.tz);
  if (c.lastDay === p.day) return false;
  if (p.hour * 60 + p.minute < c.hour * 60 + c.minute) return false;
  const to = ownerJid(sock, cfg);
  if (!to) return false;
  h.save({ rpLastDay: p.day }); // mark first: a failed send must not repeat all day
  try { await send(to, { text: build(cfg), __noSplit: true }); return true; } catch (_) { return false; }
}

/** Count every send on a socket and start the once-a-minute scheduler. Idempotent. */
function install(sock) {
  if (!sock || typeof sock.sendMessage !== 'function' || sock.__rpInstalled) return sock;
  Object.defineProperty(sock, '__rpInstalled', { value: true, enumerable: false });
  const orig = sock.sendMessage.bind(sock);
  const refresh = () => { try { const j = ownerJid(sock, {}); if (j) selfJid = j; } catch (_) { /* ignore */ } };
  sock.sendMessage = async (jid, content, opts) => {
    refresh();
    try {
      const r = await orig(jid, content, opts);
      noteSend(jid, true);
      return r;
    } catch (e) {
      noteSend(jid, false);
      throw e;
    }
  };
  if (!timer) {
    const tick = () => {
      refresh();
      flush();
      maybeSend(sock, (to, content) => orig(to, content)).catch(() => {});
    };
    timer = setInterval(tick, 60 * 1000);
    if (timer.unref) timer.unref();
  }
  return sock;
}

function status(cfg = h.load()) {
  const c = cfgOf(cfg);
  return { ...c, time: `${pad(c.hour)}:${pad(c.minute)}` };
}

module.exports = {
  install, build, risk, maybeSend, status, cfgOf, noteSend, noteCommand, noteError, flush, parts, dayBefore, blank,
  LIMITS, DEFAULT_TZ,
  _reset: () => { days = {}; dirty = false; loaded = true; selfJid = ''; },
  _days: () => days,
};
