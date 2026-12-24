/**
 * Ladybug Micro - a tiny layer that makes the bot feel like a person on the
 * other end, without making it slow.
 *
 * What it does, per command:
 *   1. Marks the incoming message as read after a short, jittered pause
 *      (blue ticks arrive like a human glanced at the phone, not instantly).
 *   2. Shows "typing..." the moment the command
 *      starts, so the indicator is visible *while the work happens*.
 *   3. Before the answer goes out, tops the typing time up to a length-based
 *      target. Time already spent running the command counts toward it, so a
 *      slow command gets NO extra delay and a quick one gets only the
 *      remainder. The layer can never be the reason a reply is late.
 *   4. Clears the indicator ("paused") after the send.
 *   5. Keeps replies to one chat in order with a small gap, so five fast
 *      messages do not land in the same millisecond.
 *
 * Two speeds, switchable with `.human fast|natural`:
 *   fast     (default) typing capped at ~1.2 s, read pause 150-450 ms
 *   natural  typing scales with length up to ~6 s, read pause 0.6-2 s
 *
 * Hard limits, by design: this layer only adds presence and pacing to messages
 * the bot was already going to send. It never sends anything on its own,
 * never replies to a chat that did not message first, and every call is
 * wrapped so a presence failure can never block or drop a reply.
 *
 * State: database/humanize.json   Kill switch: LADYBUG_HUMANIZE=0
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION = '1.6.1';
const DB_PATH = process.env.MICRO_DATA_DIR || path.join(__dirname, '../data');
const FILE = path.join(DB_PATH, 'humanize.json');
const AUDIT_FILE = path.join(DB_PATH, 'humanize-audit.jsonl');
const AUDIT_MAX_BYTES = 512 * 1024; // rotate to .1 after this size

const PROFILES = {
  fast: { readMin: 150, readMax: 450, cps: 45, minType: 250, maxType: 1200, gap: 250 },
  natural: { readMin: 600, readMax: 2000, cps: 14, minType: 700, maxType: 6000, gap: 600 },
};

const DEFAULTS = {
  enabled: true, mode: 'fast', read: true, typing: true,
  dedupe: true,        // drop duplicate deliveries of the same message id
  limit: 6,            // max commands per sender per 10 s (0 = off)
  watermark: '',        // tag added to every outgoing text/caption ('' = off by default)
  markFont: 'smallcaps', // smallcaps | bold | mono | italic | plain
  link: 'https://microbug.ntando.bot.cd/', // tap target of the badge; '' = no link. Never a GitHub URL.
  markStyle: 'text',     // always plain text: externalAdReply cards break Android rendering
  markPos: 'top',       // 'top' (header) or 'bottom' (footer)
  markFrame: 'none',    // none | box | pill | line | brackets (text styles only)
  markTime: false,      // append the local time (HH:MM) to the tag
  markInvisible: false, // append a zero-width fingerprint of this install (leak tracing)
  markSub: 'Ladybug Mini \u00b7 Ntandomods', // badge subtitle line
  quiet: null,         // { from: 'HH:MM', to: 'HH:MM' } -> natural pacing at night
  preset: 'personal',  // advanced | personal | business | regulated (see PRESETS)
  hours: null,         // { from: 'HH:MM', to: 'HH:MM', days: [1..7] } business hours; outside them pacing goes natural
  afterHours: '',      // optional one-line note sent ONLY as a reply to someone who just messaged outside hours
  audit: false,        // metadata-only audit trail (never message text)
  split: false,        // split long replies into human-sized bursts
  splitMin: 220,       // chars per burst before splitting kicks in
  splitMax: 3,         // maximum bursts per reply
  think: false,        // pause the typing indicator mid-way ("thinking")
  vip: [],             // chats that get the fast lane (digits or jids)
  chatLimit: 0,        // max outbound messages per chat per minute (0 = off)
  warmup: false,       // ramp the flood limit for the first 72 h of a new install
  bornAt: 0,           // first time this install saved settings (warm-up clock)
};

/**
 * Service presets for Ladybug Mini deployments that answer customers: personal bots,
 * small businesses, and regulated businesses such as banks and lenders.
 * lock = settings the owner cannot switch off while the preset is active.
 */
const PRESETS = {
  advanced: {
    label: 'Advanced (full feature set)',
    settings: {
      mode: 'natural', limit: 10, dedupe: true, read: true, typing: true, audit: true,
      quiet: { from: '23:00', to: '06:00' },
      markStyle: 'text', markFont: 'smallcaps', markPos: 'bottom',
      markFrame: 'none', markTime: true, markInvisible: false,
      split: true, splitMin: 220, splitMax: 3, think: true, chatLimit: 20, warmup: true,
    },
    lock: [],
  },
  personal: {
    label: 'Personal bot',
    settings: { mode: 'fast', limit: 6, dedupe: true, audit: false },
    lock: [],
  },
  business: {
    label: 'Small business',
    settings: { mode: 'natural', limit: 8, dedupe: true, read: true, typing: true, audit: true },
    lock: ['dedupe'],
  },
  regulated: {
    label: 'Regulated (bank, lender, insurer)',
    settings: { mode: 'natural', limit: 5, dedupe: true, read: true, typing: true, audit: true, markStyle: 'text', markPos: 'top', markFont: 'plain', watermark: 'AI \u{1FAC6} Automated assistant' },
    // the customer must always be told they are talking to automation, and every action is on record
    lock: ['enabled', 'watermark', 'dedupe', 'audit', 'limit'],
  },
};
const LOCKED_MIN_LIMIT = 1, LOCKED_MAX_LIMIT = 10;
const LOCKED_MSG = {
  enabled: 'pacing cannot be turned off in the regulated preset',
  watermark: 'the AI disclosure tag cannot be removed in the regulated preset',
  dedupe: 'the duplicate guard stays on in this preset',
  audit: 'the audit trail stays on in the regulated preset',
  limit: 'the flood limit stays between 1 and 10 in the regulated preset',
};

const stats = { handled: 0, duplicates: 0, limited: 0, typed: 0, typedMs: 0, savedMs: 0, reads: 0, bursts: 0, since: Date.now() };

// Payloads that are not "a person writing a message" - never delayed.
const NO_TYPING_KEYS = ['react', 'delete', 'edit', 'poll', 'forward', 'disappearingMessagesInChat'];

let cache = null;

function load() {
  if (cache) return cache;
  let saved = {};
  try {
    if (fs.existsSync(FILE)) saved = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {};
  } catch (e) {
    console.error('[humanize] load error:', e.message);
  }
  cache = enforce({ ...DEFAULTS, ...saved });
  if (!cache.salt) { cache.salt = crypto.randomBytes(16).toString('hex'); persist(cache); }
  if (!cache.bornAt) { cache.bornAt = Date.now(); persist(cache); }
  return cache;
}

/** Clamp and repair a settings object, and re-apply the locks of the active preset. */
function enforce(cfg) {
  const c = { ...cfg };
  if (!PROFILES[c.mode]) c.mode = DEFAULTS.mode;
  if (!PRESETS[c.preset]) c.preset = DEFAULTS.preset;
  c.limit = Math.max(0, Math.min(60, Math.floor(Number(c.limit) || 0)));
  c.watermark = String(c.watermark == null ? '' : c.watermark).slice(0, 60);
  c.afterHours = String(c.afterHours || '').replace(/[\r\n]+/g, ' ').slice(0, 300);
  if (!['none', 'box', 'pill', 'line', 'brackets'].includes(c.markFrame)) c.markFrame = 'none';
  // Android renders plain text reliably; externalAdReply cards on plain text can hide or drop the
  // bubble. Older installs saved markStyle 'badge'/'card' and the legacy default watermark, so
  // migrate both to a plain reply.
  const LEGACY_WATERMARK = 'AI \u{1FAC6} LADYBUG MINI';
  if (c.watermark === LEGACY_WATERMARK) c.watermark = '';
  c.markStyle = 'text';
  if (!['smallcaps', 'bold', 'mono', 'italic', 'plain', 'fullwidth', 'circled', 'serif', 'double'].includes(c.markFont)) c.markFont = 'plain';
  c.markTime = !!c.markTime;
  c.markInvisible = !!c.markInvisible;
  c.markSub = String(c.markSub == null ? '' : c.markSub).replace(/[\r\n]+/g, ' ').slice(0, 80);
  c.split = !!c.split;
  c.splitMin = Math.max(80, Math.min(1000, Math.floor(Number(c.splitMin) || 220)));
  c.splitMax = Math.max(2, Math.min(5, Math.floor(Number(c.splitMax) || 3)));
  c.think = !!c.think;
  c.chatLimit = Math.max(0, Math.min(60, Math.floor(Number(c.chatLimit) || 0)));
  c.warmup = !!c.warmup;
  c.vip = Array.isArray(c.vip)
    ? [...new Set(c.vip.map((v) => String(v).replace(/\D/g, '')).filter((v) => v.length >= 6))].slice(0, 200)
    : [];
  if (c.link && (!/^https:\/\/\S+$/i.test(c.link) || GITHUB.test(c.link))) c.link = '';
  const okTime = (t) => /^\d{1,2}:\d{2}$/.test(String(t || ''));
  if (c.quiet && !(okTime(c.quiet.from) && okTime(c.quiet.to))) c.quiet = null;
  if (c.hours) {
    if (!(okTime(c.hours.from) && okTime(c.hours.to))) c.hours = null;
    else c.hours = { from: c.hours.from, to: c.hours.to, days: normDays(c.hours.days) };
  }
  const lock = PRESETS[c.preset].lock;
  if (lock.includes('enabled')) c.enabled = true;
  if (lock.includes('dedupe')) c.dedupe = true;
  if (lock.includes('audit')) c.audit = true;
  if (lock.includes('limit')) c.limit = Math.max(LOCKED_MIN_LIMIT, Math.min(LOCKED_MAX_LIMIT, c.limit || LOCKED_MAX_LIMIT));
  if (lock.includes('watermark') && !c.watermark.trim()) c.watermark = PRESETS[c.preset].settings.watermark || DEFAULTS.watermark;
  return c;
}

function normDays(d) {
  const all = [1, 2, 3, 4, 5, 6, 7];
  if (!Array.isArray(d)) return [1, 2, 3, 4, 5];
  const out = [...new Set(d.map(Number).filter((n) => all.includes(n)))].sort();
  return out.length ? out : [1, 2, 3, 4, 5];
}

/** Which keys of a patch the active preset refuses. Returns [] when everything is allowed. */
function blockedBy(patch, cfg = load()) {
  const lock = PRESETS[cfg.preset].lock;
  const out = [];
  if (lock.includes('enabled') && patch.enabled === false) out.push('enabled');
  if (lock.includes('watermark') && 'watermark' in patch && !String(patch.watermark || '').trim()) out.push('watermark');
  if (lock.includes('dedupe') && patch.dedupe === false) out.push('dedupe');
  if (lock.includes('audit') && patch.audit === false) out.push('audit');
  if (lock.includes('limit') && 'limit' in patch && !(patch.limit >= LOCKED_MIN_LIMIT && patch.limit <= LOCKED_MAX_LIMIT)) out.push('limit');
  return out;
}

/** Atomic write: a crash mid-save can never leave a half-written settings file. */
function persist(cfg) {
  try {
    if (!fs.existsSync(DB_PATH)) fs.mkdirSync(DB_PATH, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
    fs.renameSync(tmp, FILE);
    return true;
  } catch (e) {
    console.error('[humanize] save error:', e.message);
    return false;
  }
}

function save(patch) {
  const cur = load();
  const blocked = blockedBy(patch || {}, cur);
  const safe = { ...(patch || {}) };
  for (const k of blocked) delete safe[k];
  const next = enforce({ ...cur, ...safe });
  const before = cur;
  cache = next;
  if (!persist(next)) return false;
  const changed = Object.keys(safe).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(next[k]));
  if (changed.length) audit('config', { keys: changed });
  return blocked.length ? { ok: true, blocked: blocked.map((k) => LOCKED_MSG[k]) } : true;
}

/** Switch service preset and apply its recommended settings. */
function applyPreset(name, extra = {}) {
  const key = String(name || '').toLowerCase().replace(/^bank$|^lender$/, 'regulated');
  if (!PRESETS[key]) return false;
  audit('preset', { from: load().preset, to: key });
  // leaving a locked preset first drops its locks so the new settings can be written
  cache = { ...load(), preset: 'personal' };
  return save({ ...PRESETS[key].settings, ...extra, preset: key, enabled: true });
}

function settings() {
  const { salt, ...pub } = load(); // the audit salt never leaves this module
  return pub;
}

function isEnabled() {
  if (/^(0|false|off|no)$/i.test(process.env.LADYBUG_HUMANIZE || '')) return false;
  return load().enabled !== false;
}

const rand = (min, max) => min + Math.random() * (max - min);
const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** Pause before the read receipt, in ms. */
function readDelay(mode = load().mode) {
  const p = PROFILES[mode] || PROFILES.fast;
  return Math.round(rand(p.readMin, p.readMax));
}

/**
 * How long a person would take to type `text`, in ms. Length-based with +-20%
 * jitter, clamped to the profile. Pure apart from the jitter, which tests can
 * pin by passing `jitter` (0.8 - 1.2).
 */
function typingTarget(text, mode = load().mode, jitter = rand(0.8, 1.2)) {
  const p = PROFILES[mode] || PROFILES.fast;
  const str = String(text || '');
  // CJK, Hangul, Arabic and Hebrew take longer per character to type.
  const wide = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0590-\u06ff]/.test(str) ? 0.5 : 1;
  const raw = (str.length / (p.cps * wide)) * 1000 * jitter;
  return Math.round(Math.min(p.maxType, Math.max(p.minType, raw)));
}


/**
 * Add the watermark to ANY outgoing payload a command can send.
 *  - text / image / video / document / audio / sticker: card style puts the tag in the reply card
 *    (not selectable, so it cannot be copied); text style adds a line or a caption
 *  - buttons, list menus and template buttons: the tag goes into their footer
 *  - reactions, deletes, edits, polls, forwards and raw interactive messages are left alone
 * Idempotent: running it twice never double-marks.
 */
const THUMB = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/7QBQUGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAABgcAm4AE01hZGUgd2l0aCBHb29nbGUgQUk4QklNBCUAAAAAABDIs4lltEU3qRin51mYyOP2/+EDAWh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC8APHg6eG1wbWV0YSB4bWxuczp4PSJhZG9iZTpuczptZXRhLyIgeDp4bXB0az0iQWRvYmUgWE1QIENvcmUgNy4wLWMwMDAiPgo8cmRmOlJERiB4bWxuczpyZGY9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkvMDIvMjItcmRmLXN5bnRheC1ucyMiIHhtbG5zOnhtcD0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wLyIgeG1sbnM6ZGM9Imh0dHA6Ly9wdXJsLm9yZy9kYy9lbGVtZW50cy8xLjEvIiB4bWxuczpleGlmPSJodHRwOi8vbnMuYWRvYmUuY29tL2V4aWYvMS4wLyIgeG1sbnM6eG1sPSJodHRwOi8vd3d3LnczLm9yZy9YTUwvMTk5OC9uYW1lc3BhY2UiIHhtbG5zOklwdGM0eG1wRXh0PSJodHRwOi8vaXB0Yy5vcmcvc3RkL0lwdGM0eG1wRXh0LzIwMDgtMDItMjkvIiB4bWxuczpwaG90b3Nob3A9Imh0dHA6Ly9ucy5hZG9iZS5jb20vcGhvdG9zaG9wLzEuMC8iPgogIDxyZGY6RGVzY3JpcHRpb24gcmRmOmFib3V0PSIiIElwdGM0eG1wRXh0OkRpZ2l0YWxTb3VyY2VGaWxlVHlwZT0iaHR0cDovL2N2LmlwdGMub3JnL25ld3Njb2Rlcy9kaWdpdGFsc291cmNldHlwZS90cmFpbmVkQWxnb3JpdGhtaWNNZWRpYSIgSXB0YzR4bXBFeHQ6RGlnaXRhbFNvdXJjZVR5cGU9Imh0dHA6Ly9jdi5pcHRjLm9yZy9uZXdzY29kZXMvZGlnaXRhbHNvdXJjZXR5cGUvdHJhaW5lZEFsZ29yaXRobWljTWVkaWEiIHBob3Rvc2hvcDpDcmVkaXQ9Ik1hZGUgd2l0aCBHb29nbGUgQUkiLz4KPC9yZGY6UkRGPgo8L3g6eG1wbWV0YT4K/9sAQwAJBgcIBwYJCAcICgoJCw0WDw0MDA0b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', 'base64');
const NEVER_MARK = ['react', 'delete', 'poll', 'forward', 'interactiveMessage', 'disappearingMessagesInChat', 'groupInvite'];
const MEDIA_KEYS = ['image', 'video', 'document', 'audio', 'sticker'];
// ---- tag fonts: letters are swapped for Unicode look-alikes, emoji and symbols are untouched ----
const SMALLCAPS = { a: '\u1d00', b: '\u0299', c: '\u1d04', d: '\u1d05', e: '\u1d07', f: '\ua730', g: '\u0262', h: '\u029c', i: '\u026a', j: '\u1d0a', k: '\u1d0b', l: '\u029f', m: '\u1d0d', n: '\u0274', o: '\u1d0f', p: '\u1d18', q: '\u01eb', r: '\u0280', s: '\ua731', t: '\u1d1b', u: '\u1d1c', v: '\u1d20', w: '\u1d21', x: 'x', y: '\u028f', z: '\u1d22' };
const MATH = { bold: [0x1d5d4, 0x1d5ee], mono: [0x1d670, 0x1d68a], italic: [0x1d63c, 0x1d656], serif: [0x1d400, 0x1d41a] };
// double-struck capitals that live outside the astral block (holes in the Unicode range)
const DOUBLE_HOLES = { C: 0x2102, H: 0x210d, N: 0x2115, P: 0x2119, Q: 0x211a, R: 0x211d, Z: 0x2124 };
function styleText(str, font) {
  const text = String(str || '');
  if (!font || font === 'plain') return text;
  let out = '';
  for (const ch of text) {
    const lower = ch.toLowerCase();
    if (font === 'smallcaps') { out += /[a-z]/.test(lower) ? SMALLCAPS[lower] : ch; continue; }
    const c = ch.codePointAt(0);
    if (font === 'fullwidth') {
      if (c >= 65 && c <= 90) out += String.fromCodePoint(0xff21 + c - 65);
      else if (c >= 97 && c <= 122) out += String.fromCodePoint(0xff41 + c - 97);
      else if (c >= 48 && c <= 57) out += String.fromCodePoint(0xff10 + c - 48);
      else out += ch;
      continue;
    }
    if (font === 'circled') {
      if (c >= 65 && c <= 90) out += String.fromCodePoint(0x24b6 + c - 65);
      else if (c >= 97 && c <= 122) out += String.fromCodePoint(0x24d0 + c - 97);
      else out += ch;
      continue;
    }
    if (font === 'double') {
      if (c >= 65 && c <= 90) out += String.fromCodePoint(DOUBLE_HOLES[ch] || (0x1d538 + c - 65));
      else if (c >= 97 && c <= 122) out += String.fromCodePoint(0x1d552 + c - 97);
      else if (c >= 48 && c <= 57) out += String.fromCodePoint(0x1d7d8 + c - 48);
      else out += ch;
      continue;
    }
    const base = MATH[font];
    if (!base) { out += ch; continue; }
    if (c >= 65 && c <= 90) out += String.fromCodePoint(base[0] + c - 65);
    else if (c >= 97 && c <= 122) out += String.fromCodePoint(base[1] + c - 97);
    else out += ch;
  }
  return out;
}

// ---- watermark v2: frames, clock, invisible fingerprint ----
/** Zero-width characters are invisible in WhatsApp but survive copy/paste. */
const stripZW = (v) => String(v == null ? '' : v).replace(/[\u200b-\u200d\ufeff]/g, '');

function clockStr(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${p(date.getHours())}:${p(date.getMinutes())}`;
}

/** Draw a frame around the tag. Emoji count as two columns. */
function frameMark(text, kind) {
  const str = String(text || '');
  const width = [...str].reduce((n, ch) => n + (ch.codePointAt(0) > 0x2e7f ? 2 : 1), 0);
  if (kind === 'box') {
    const bar = '\u2500'.repeat(width + 2);
    return `\u256d${bar}\u256e\n\u2502 ${str} \u2502\n\u2570${bar}\u256f`;
  }
  if (kind === 'pill') return `\u2590 ${str} \u258c`;
  if (kind === 'line') return `\u2500\u2500 ${str} \u2500\u2500`;
  if (kind === 'brackets') return `\u300c ${str} \u300d`;
  return str;
}

/** A per-install zero-width fingerprint: 40 bits of HMAC, one char per bit. */
function fingerprint(cfg) {
  const hex = crypto.createHmac('sha256', String(cfg.salt || '')).update('micro-fingerprint').digest('hex').slice(0, 10);
  let out = '';
  for (const ch of hex) {
    const n = parseInt(ch, 16);
    for (let b = 3; b >= 0; b--) out += ((n >> b) & 1) ? '\u200c' : '\u200b';
    out += '\u200d';
  }
  return out;
}

/**
 * The tag as it should appear on a text bubble, plus the bare styled core that
 * idempotency checks compare against (so the tag is never added twice).
 */
function renderMark(cfg = load()) {
  const base = String(cfg.watermark || '').trim().slice(0, 60);
  if (!base) return { core: '', display: '' };
  const core = styleText(base, cfg.markFont);
  let display = core + (cfg.markTime ? ` \u00b7 ${clockStr()}` : '');
  if (cfg.markFrame && cfg.markFrame !== 'none') display = frameMark(display, cfg.markFrame);
  if (cfg.markInvisible) display += fingerprint(cfg);
  return { core, display };
}

// Chunks of a split reply that already carry (or deliberately skip) the tag.
const preMarked = new WeakSet();

const GITHUB = /github(usercontent|assets)?\.com|git\.io/i;
/** Badges must never point at GitHub: strip those links from any externalAdReply. */
function scrubLinks(content) {
  const ad = content && content.contextInfo && content.contextInfo.externalAdReply;
  if (!ad || !(GITHUB.test(ad.sourceUrl || '') || GITHUB.test(ad.mediaUrl || ''))) return content;
  const clean = { ...ad };
  for (const k of ['sourceUrl', 'mediaUrl']) if (GITHUB.test(clean[k] || '')) delete clean[k];
  return { ...content, contextInfo: { ...content.contextInfo, externalAdReply: clean } };
}

function applyWatermark(content, cfg = load()) {
  if (content && typeof content === 'object' && preMarked.has(content)) return content;
  if (content && typeof content === 'object') content = scrubLinks(content);
  const { core, display: mark } = renderMark(cfg);
  if (!mark || !content || typeof content !== 'object') return content;
  if (NEVER_MARK.some((k) => k in content)) return content;

  // Menus made of buttons or lists: use the footer line.
  if (['buttons', 'templateButtons', 'sections', 'listMessage'].some((k) => k in content)) {
    const f = String(content.footer || '');
    if (stripZW(f).includes(core)) return content;
    return { ...content, footer: f ? `${f} \u00b7 ${mark}` : mark };
  }

  const hasText = typeof content.text === 'string' && content.text.trim();
  const hasMedia = MEDIA_KEYS.some((k) => k in content);
  if (!hasText && !hasMedia) return content;

  // Edited messages: WhatsApp ignores cards on an edit, so the tag has to live in the text.
  // It joins the bot's own "> footer" quote block when there is one, so it reads as one signature.
  if ('edit' in content && hasText) {
    const body = content.text;
    if (stripZW(body).includes(core)) return content;
    const last = body.trimEnd().split('\n').pop();
    const sep = last.startsWith('>') ? '\n' : '\n\n';
    return { ...content, text: `${body.trimEnd()}${sep}> ${mark}` };
  }

  // Card/badge style removed: externalAdReply on plain text is not reliably rendered on Android.

  const key = hasText ? 'text' : (typeof content.caption === 'string' && content.caption.trim() ? 'caption' : null);
  if (!key) {
    // media without a caption: only visual media can carry one
    if (['image', 'video', 'document'].some((k) => k in content)) return { ...content, caption: mark };
    return content;
  }
  const body = content[key];
  if (stripZW(body).includes(core)) return content;
  return { ...content, [key]: cfg.markPos === 'bottom' ? `${body}\n\n${mark}` : `${mark}\n${body}` };
}

/**
 * Mark EVERYTHING the bot sends, from every code path (commands, welcome messages, antilink,
 * auto-replies, weekly songs...). Patches the socket in place once, right after it is created.
 * Pacing is separate (humanizeSocket); this only adds the tag.
 */
function markSocket(sock) {
  if (!sock || typeof sock.sendMessage !== 'function' || sock.__lbMarked) return sock;
  const orig = sock.sendMessage.bind(sock);
  sock.sendMessage = (jid, content, options) => {
    try {
      content = stripInternal(content);
      if (isEnabled() && !isSystemJid(jid)) content = applyWatermark(content);
    } catch (_) { /* tagging must never stop a send */ }
    return orig(jid, content, options);
  };
  sock.__lbMarked = true;
  return sock;
}

/** Drop internal flags (__noSplit, __noCard, any _-prefixed key) before Baileys sees them. */
function stripInternal(content) {
  if (!content || typeof content !== 'object' || Buffer.isBuffer(content)) return content;
  let changed = false;
  const out = {};
  for (const [k, v] of Object.entries(content)) {
    if (k.startsWith('_')) { changed = true; continue; }
    out[k] = v;
  }
  return changed ? out : content;
}

/** What the bot would "be doing" for this payload: composing, recording or nothing. */
function presenceFor(content) {
  if (!content || typeof content !== 'object') return null;
  if (NO_TYPING_KEYS.some((k) => k in content)) return null;
  // Auditory presence removed: voice notes never show a "recording..." indicator.
  if (content.audio) return null;
  if (typeof content.text === 'string' && content.text.trim()) return 'composing';
  if (typeof content.caption === 'string' && content.caption.trim()) return 'composing';
  // images, video, documents, stickers, locations, contacts: a short "picking it" beat
  if (['image', 'video', 'document', 'sticker', 'location', 'contacts'].some((k) => k in content)) return 'composing';
  return null;
}

function textOf(content) {
  if (!content) return '';
  return String(content.text || content.caption || '');
}

// jid -> { at: ms when the command started, tail: promise chain, last: ms of last send }
const chats = new Map();
const MAX_CHATS = 500;

function chatState(jid) {
  let s = chats.get(jid);
  if (!s) {
    if (chats.size >= MAX_CHATS) chats.delete(chats.keys().next().value);
    s = { at: 0, tail: Promise.resolve(), last: 0 };
    chats.set(jid, s);
  }
  return s;
}

async function safePresence(sock, type, jid) {
  try {
    await sock.sendPresenceUpdate(type, jid);
  } catch (_) {
    /* presence is cosmetic, never fatal */
  }
}

const isSystemJid = (jid) =>
  !jid || jid.includes('@broadcast') || jid.includes('status.broadcast') || jid.includes('@newsletter');


// ---- dedupe: the same message id delivered twice is processed once ----
const seen = new Map();
const SEEN_TTL = 2 * 60 * 1000;
function isDuplicate(id) {
  if (!id) return false;
  const now = Date.now();
  if (seen.size > 2000) for (const [k, t] of seen) if (now - t > SEEN_TTL) seen.delete(k);
  if (seen.size > 4000) seen.clear();
  if (seen.has(id) && now - seen.get(id) < SEEN_TTL) return true;
  seen.set(id, now);
  return false;
}

// ---- per-sender limiter: sliding 10 s window, owner exempt ----
const hits = new Map();
const WINDOW = 10 * 1000;
function overLimit(sender, limit) {
  if (!sender || !limit) return false;
  const now = Date.now();
  const arr = (hits.get(sender) || []).filter((t) => now - t < WINDOW);
  arr.push(now);
  hits.set(sender, arr);
  if (hits.size > 2000) hits.clear();
  return arr.length > limit;
}
const warned = new Map();
const noted = new Map();      // jid -> last after-hours note, so a customer gets it once per 6 h
const NOTE_EVERY = 6 * 60 * 60 * 1000;

// ---- quiet hours: more human (slower) pacing at night, never a refusal ----
function inQuiet(q, date = new Date()) {
  if (!q || !q.from || !q.to) return false;
  const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  const cur = date.getHours() * 60 + date.getMinutes();
  const a = toMin(q.from), b = toMin(q.to);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}
/** True while the business is open (always true when no hours are set). days: 1 = Monday ... 7 = Sunday. */
function isOpen(hours, date = new Date()) {
  if (!hours || !hours.from || !hours.to) return true;
  const day = date.getDay() === 0 ? 7 : date.getDay();
  const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  const cur = date.getHours() * 60 + date.getMinutes();
  const a = toMin(hours.from), b = toMin(hours.to);
  const days = normDays(hours.days);
  if (a <= b) return days.includes(day) && cur >= a && cur < b;
  // overnight shift, e.g. 22:00-06:00: the early-morning part belongs to the previous day's shift
  const prev = day === 1 ? 7 : day - 1;
  return (cur >= a && days.includes(day)) || (cur < b && days.includes(prev));
}
/** Chats on the VIP list skip quiet-hours slowdown and always get the fast lane. */
function isVip(jid, cfg = load()) {
  const list = Array.isArray(cfg.vip) ? cfg.vip : [];
  if (!list.length) return false;
  const digits = String(jid || '').replace(/\D/g, '');
  if (!digits) return false;
  return list.some((v) => {
    const d = String(v).replace(/\D/g, '');
    return d.length >= 6 && (digits === d || digits.endsWith(d));
  });
}

function effectiveMode(cfg = load(), jid = '') {
  if (jid && isVip(jid, cfg)) return 'fast';
  return inQuiet(cfg.quiet) || !isOpen(cfg.hours) ? 'natural' : cfg.mode;
}

// ---- per-chat outbound rate limit: at most N messages a minute to one chat ----
const chatOut = new Map();
function chatWait(jid, limit) {
  if (!limit) return 0;
  const now = Date.now();
  const arr = (chatOut.get(jid) || []).filter((t) => now - t < 60000);
  chatOut.set(jid, arr);
  if (chatOut.size > 500) chatOut.clear();
  if (arr.length < limit) return 0;
  return Math.max(0, 60000 - (now - arr[0]));
}
function noteOut(jid) {
  const now = Date.now();
  const arr = (chatOut.get(jid) || []).filter((t) => now - t < 60000);
  arr.push(now);
  chatOut.set(jid, arr);
  if (chatOut.size > 500) chatOut.clear();
}

/** Warm-up: a fresh number starts cautious and ramps up over 72 h. */
function rampLimit(cfg = load()) {
  const limit = Number(cfg.limit) || 0;
  if (!cfg.warmup || !limit) return limit;
  const ageH = (Date.now() - (Number(cfg.bornAt) || Date.now())) / 3600000;
  const cap = ageH < 24 ? 3 : ageH < 72 ? 5 : limit;
  return Math.min(limit, cap);
}

/**
 * Split a long text reply into human-sized bursts. Returns an array of strings,
 * or null when the payload should be sent as one message.
 */
function splitText(content, cfg) {
  if (!cfg.split || !content || typeof content !== 'object') return null;
  if (typeof content.text !== 'string') return null;
  if (content.__noSplit === true) return null;
  if ('edit' in content) return null;
  if (['buttons', 'templateButtons', 'sections', 'listMessage'].some((k) => k in content)) return null;
  if (MEDIA_KEYS.some((k) => k in content)) return null;
  const text = content.text;
  const min = cfg.splitMin || 220;
  const max = cfg.splitMax || 3;
  if (text.length < min * 1.6) return null;

  const out = [];
  let cur = '';
  const sentences = text.match(/[^.!?\n]+[.!?]*\s*/g) || [text];
  for (const s of sentences) {
    if (cur && (cur + s).length > min && out.length < max - 1) { out.push(cur.trim()); cur = s; }
    else cur += s;
  }
  if (cur.trim()) out.push(cur.trim());

  if (out.length < 2) {
    // no sentence breaks: fall back to word boundaries
    out.length = 0; cur = '';
    for (const w of text.split(/\s+/)) {
      if (cur && (cur + ' ' + w).length > min && out.length < max - 1) { out.push(cur.trim()); cur = w; }
      else cur = cur ? cur + ' ' + w : w;
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out.length > 1 ? out : null;
}

// ---- audit trail: WHAT happened, never the message. Ring buffer in memory + append-only file ----
const auditRing = [];
function audit(type, data = {}) {
  try {
    const entry = { t: new Date().toISOString(), type, ...data };
    auditRing.push(entry);
    if (auditRing.length > 100) auditRing.shift();
    if (!cache || !cache.audit) return;
    if (!fs.existsSync(DB_PATH)) fs.mkdirSync(DB_PATH, { recursive: true });
    try { if (fs.statSync(AUDIT_FILE).size > AUDIT_MAX_BYTES) fs.renameSync(AUDIT_FILE, AUDIT_FILE + '.1'); } catch (_) { /* no file yet */ }
    fs.appendFileSync(AUDIT_FILE, JSON.stringify(entry) + '\n', 'utf8');
  } catch (_) { /* auditing must never stop a reply */ }
}
function recentAudit(n = 10) {
  return auditRing.slice(-Math.max(1, Math.min(50, n)));
}
// Keyed hash (per-install secret salt) so the audit trail can tell customers apart without storing
// phone numbers. Without the salt in humanize.json the ids cannot be matched back to numbers.
function anon(jid) {
  return crypto.createHmac('sha256', String(load().salt || '')).update(String(jid || '')).digest('hex').slice(0, 12);
}

function getStats() {
  return { ...stats, avgTypingMs: stats.typed ? Math.round(stats.typedMs / stats.typed) : 0, uptimeMs: Date.now() - stats.since };
}

/**
 * Call once when a command is about to run. Fire-and-forget: it returns at
 * once and never delays the command.
 */
function onIncoming(sock, msg, info = {}) {
  try {
    if (!isEnabled() || !msg?.key || msg.key.fromMe) return true;
    const jid = msg.key.remoteJid;
    if (isSystemJid(jid)) return true;
    const cfg = load();

    if (cfg.dedupe && isDuplicate(msg.key.id)) { stats.duplicates++; audit('duplicate', { c: anon(jid) }); return false; }

    if (!info.isOwner && overLimit(info.sender || msg.key.participant || jid, rampLimit(cfg))) {
      stats.limited++;
      audit('limited', { c: anon(info.sender || jid) });
      const who = info.sender || jid;
      if (Date.now() - (warned.get(who) || 0) > WINDOW) {
        warned.set(who, Date.now());
        if (warned.size > 2000) warned.clear();
        sock.sendMessage(jid, { text: '⏳ Easy there, one at a time please.' }, { quoted: msg }).catch(() => {});
      }
      return false;
    }

    stats.handled++;
    const open = isOpen(cfg.hours);
    audit('handled', { c: anon(jid), open });
    if (!open && cfg.afterHours && !info.isOwner && Date.now() - (noted.get(jid) || 0) > NOTE_EVERY) {
      noted.set(jid, Date.now());
      if (noted.size > 2000) noted.clear();
      sock.sendMessage(jid, { text: cfg.afterHours }, { quoted: msg }).catch(() => {});
      audit('after_hours_note', { c: anon(jid) });
    }
    chatState(jid).at = Date.now();
    const mode = effectiveMode(cfg);
    if (cfg.typing) safePresence(sock, 'composing', jid);
    if (cfg.read) {
      setTimeout(() => { stats.reads++; sock.readMessages([msg.key]).catch(() => {}); }, readDelay(mode));
    }
    return true;
  } catch (_) {
    return true; /* never block the handler because of this layer */
  }
}

/**
 * Wrap sendMessage so replies are paced like typing. Cached per socket; wraps
 * the object it is given the same way brandSocket does, so all other
 * properties keep working.
 */
const proxies = new WeakMap();

function planParts(content, cfg) {
  const chunks = splitText(content, cfg);
  if (!chunks) return [applyWatermark(content, cfg)];
  const bottom = cfg.markPos === 'bottom';
  return chunks.map((t, i) => {
    const base = { ...content, text: t };
    const marked = bottom ? i === chunks.length - 1 : i === 0;
    if (marked) return applyWatermark(base, cfg);
    preMarked.add(base); // the tag belongs to the reply, not to every burst
    return base;
  });
}

function humanizeSocket(sock) {
  if (!sock || typeof sock.sendMessage !== 'function') return sock;
  const existing = proxies.get(sock);
  if (existing) return existing;

  const proxy = Object.create(sock);
  proxy.sendMessage = async (jid, content, options) => {
    // Internal flags (__noSplit, __noCard, any _-prefixed key) never reach the socket.
    // __noSplit messages (menus, command indexes) bypass burst splitting and pacing.
    if (content && typeof content === 'object' && !Buffer.isBuffer(content)) {
      const keys = Object.keys(content);
      if (keys.some((k) => k.startsWith('_'))) {
        const noSplit = content.__noSplit === true;
        const clean = { ...content };
        for (const k of keys) if (k.startsWith('_')) delete clean[k];
        if (noSplit) return sock.sendMessage(jid, clean, options);
        content = clean;
      }
    }
    if (!isEnabled() || isSystemJid(jid)) return sock.sendMessage(jid, content, options);
    const cfg = load();
    const parts = planParts(content, cfg);
    const kind = cfg.typing ? presenceFor(parts[0]) : null;
    if (!kind && parts.length === 1) return sock.sendMessage(jid, parts[0], options);

    const mode = effectiveMode(cfg, jid);
    const p = PROFILES[mode] || PROFILES.fast;
    const state = chatState(jid);
    if (parts.length > 1) stats.bursts++;

    // Serialise per chat so quick bursts stay in order with a human-sized gap.
    const run = async () => {
      let last;
      for (let i = 0; i < parts.length; i++) {
        const chunk = parts[i];
        const opts = i === 0 ? options : undefined;
        const k = cfg.typing ? presenceFor(chunk) : null;
        if (!k) {
          last = await sock.sendMessage(jid, chunk, opts);
          noteOut(jid);
          state.last = Date.now();
          continue;
        }
        const started = i === 0 ? (state.at || Date.now()) : Date.now();
        const target = typingTarget(textOf(chunk), mode);
        const alreadySpent = Date.now() - started;
        const sinceLast = Date.now() - state.last;
        let wait = Math.max(target - alreadySpent, p.gap - sinceLast, 0);
        const cap = chatWait(jid, cfg.chatLimit);
        if (cap > wait) wait = cap;

        stats.savedMs += Math.min(alreadySpent, target);
        if (wait > 0) {
          stats.typed++; stats.typedMs += wait;
          if (cfg.think && wait > 1500) {
            // a person does not type at a constant speed: type, pause, type again
            const cut = Math.round(wait * 0.55);
            await safePresence(sock, k, jid);
            await sleep(cut);
            await safePresence(sock, 'paused', jid);
            await sleep(Math.round(rand(250, 600)));
            await safePresence(sock, k, jid);
            await sleep(Math.max(0, wait - cut));
          } else {
            await safePresence(sock, k, jid);
            await sleep(wait);
          }
        }
        try {
          last = await sock.sendMessage(jid, chunk, opts);
          noteOut(jid);
        } finally {
          state.last = Date.now();
          if (i === 0) state.at = 0; // the next send in this burst counts from now
          safePresence(sock, 'paused', jid);
        }
      }
      return last;
    };

    const result = state.tail.then(run, run);
    state.tail = result.catch(() => {});
    return result;
  };

  proxies.set(sock, proxy);
  return proxy;
}

// The loader (utils/humanize.js in the bot) attaches itself here so `.human update` can talk to it.
let shimApi = null;
function attachShim(api) { shimApi = api; }
function shim() { return shimApi; }

const guard = require('./guard');
module.exports = {
  guard,
  attachShim,
  shim,
  VERSION,
  PRESETS,
  PROFILES,
  DEFAULTS,
  load,
  save,
  settings,
  isEnabled,
  readDelay,
  typingTarget,
  presenceFor,
  applyWatermark,
  stripInternal,
  renderMark,
  frameMark,
  fingerprint,
  stripZW,
  clockStr,
  styleText,
  splitText,
  isVip,
  chatWait,
  noteOut,
  rampLimit,
  scrubLinks,
  markSocket,
  onIncoming,
  getStats,
  isDuplicate,
  overLimit,
  inQuiet,
  isOpen,
  effectiveMode,
  applyPreset,
  blockedBy,
  audit,
  recentAudit,
  anon,
  humanizeSocket,
  _reset: () => {
    cache = null;
    chats.clear(); seen.clear(); hits.clear(); warned.clear(); noted.clear(); chatOut.clear(); auditRing.length = 0;
  },
};
/* @micro-service-only-start */
// Service-only Supabase bridge. scripts/build.js strips this block from the signed bot core,
// so bots keep their no-network, local-settings-file privacy contract.
let microStore = null;
const __microOrig = { load, persist, audit, recentAudit, getStats, isDuplicate, overLimit, noteOut };
function __microGuardSnapshot() {
  return {
    seen: Array.from(seen.entries()).slice(-500),
    hits: Array.from(hits.entries()).slice(-500),
    warned: Array.from(warned.entries()).slice(-500),
    noted: Array.from(noted.entries()).slice(-500),
    chatOut: Array.from(chatOut.entries()).slice(-500),
  };
}
function __microSaveGuards() {
  if (!microStore || typeof microStore.saveGuards !== 'function') return;
  try { microStore.saveGuards(__microGuardSnapshot()); } catch (_) {}
}
function __microLoadGuards(g) {
  if (!g || typeof g !== 'object') return;
  const fill = (map, arr) => {
    if (!Array.isArray(arr)) return;
    map.clear();
    for (const pair of arr) if (Array.isArray(pair)) map.set(pair[0], pair[1]);
  };
  fill(seen, g.seen); fill(hits, g.hits); fill(warned, g.warned); fill(noted, g.noted); fill(chatOut, g.chatOut);
}
function attachStore(adapter) {
  microStore = adapter || null;
  cache = null;
  if (!microStore) return;
  try {
    const st = typeof microStore.getStats === 'function' ? microStore.getStats() : null;
    if (st && typeof st === 'object') {
      for (const k of ['handled', 'duplicates', 'limited', 'typed', 'typedMs', 'savedMs', 'reads', 'bursts', 'since']) {
        if (st[k] != null && Number.isFinite(Number(st[k]))) stats[k] = Number(st[k]);
      }
    }
    const g = typeof microStore.getGuards === 'function' ? microStore.getGuards() : null;
    __microLoadGuards(g);
  } catch (_) {}
}
load = function () {
  if (!microStore) return __microOrig.load();
  if (cache) return cache;
  let saved = {};
  try { saved = microStore.getSettings() || {}; } catch (e) { console.error('[humanize] store load error:', e.message); }
  cache = enforce({ ...DEFAULTS, ...saved });
  if (!cache.salt) { cache.salt = crypto.randomBytes(16).toString('hex'); persist(cache); }
  if (!cache.bornAt) { cache.bornAt = Date.now(); persist(cache); }
  return cache;
};
persist = function (cfg) {
  if (!microStore) return __microOrig.persist(cfg);
  try { return microStore.saveSettings(cfg) !== false; } catch (e) { console.error('[humanize] store save error:', e.message); return false; }
};
audit = function (type, data = {}) {
  if (!microStore) return __microOrig.audit(type, data);
  try {
    const entry = { t: new Date().toISOString(), type, ...data };
    auditRing.push(entry);
    if (auditRing.length > 100) auditRing.shift();
    if (!cache || !cache.audit) return;
    microStore.appendLog(entry);
  } catch (_) {}
};
recentAudit = function (n = 10) {
  if (!microStore) return __microOrig.recentAudit(n);
  const max = Math.max(1, Math.min(50, n));
  let stored = [];
  try { stored = typeof microStore.recentLogs === 'function' ? microStore.recentLogs(max) : []; } catch (_) {}
  const merged = [...stored];
  for (const e of auditRing.slice(-max)) {
    if (!merged.some((x) => x.t === e.t && x.type === e.type)) merged.push(e);
  }
  return merged.slice(-max);
};
isDuplicate = function (id) {
  const r = __microOrig.isDuplicate(id);
  __microSaveGuards();
  return r;
};
overLimit = function (sender, limit) {
  const r = __microOrig.overLimit(sender, limit);
  __microSaveGuards();
  return r;
};
noteOut = function (jid) {
  __microOrig.noteOut(jid);
  __microSaveGuards();
};
getStats = function () { return __microOrig.getStats(); };
module.exports.attachStore = attachStore;
module.exports.load = load;
module.exports.persist = persist;
module.exports.audit = audit;
module.exports.recentAudit = recentAudit;
module.exports.getStats = getStats;
module.exports.isDuplicate = isDuplicate;
module.exports.overLimit = overLimit;
module.exports.noteOut = noteOut;
module.exports._storeSnapshot = () => ({
  stats: {
    handled: stats.handled, duplicates: stats.duplicates, limited: stats.limited,
    typed: stats.typed, typedMs: stats.typedMs, savedMs: stats.savedMs,
    reads: stats.reads, bursts: stats.bursts, since: stats.since,
  },
  guards: __microGuardSnapshot(),
});
/* @micro-service-only-end */
