/**
 * Ladybug Micro - a tiny layer that makes the bot feel like a person on the
 * other end, without making it slow.
 *
 * What it does, per command:
 *   1. Marks the incoming message as read after a short, jittered pause
 *      (blue ticks arrive like a human glanced at the phone, not instantly).
 *   2. Shows "typing..." (or "recording audio...") the moment the command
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

const DB_PATH = process.env.MICRO_DATA_DIR || path.join(__dirname, '../data');
const FILE = path.join(DB_PATH, 'humanize.json');

const PROFILES = {
  fast: { readMin: 150, readMax: 450, cps: 45, minType: 250, maxType: 1200, gap: 250 },
  natural: { readMin: 600, readMax: 2000, cps: 14, minType: 700, maxType: 6000, gap: 600 },
};

const DEFAULTS = {
  enabled: true, mode: 'fast', read: true, typing: true,
  dedupe: true,        // drop duplicate deliveries of the same message id
  limit: 6,            // max commands per sender per 10 s (0 = off)
  watermark: 'AI \u{1FAC6} LADYBUG MINI', // tag added to every outgoing text/caption ('' = off)
  markFont: 'smallcaps', // smallcaps | bold | mono | italic | plain
  link: 'https://microbug.ntando.bot.cd/', // tap target of the badge; '' = no link. Never a GitHub URL.
  markStyle: 'badge',    // 'card' = tag in the reply card (cannot be selected or copied), 'text' = plain line
  markPos: 'top',       // 'top' (header) or 'bottom' (footer)
  quiet: null,         // { from: 'HH:MM', to: 'HH:MM' } -> natural pacing at night
};

const stats = { handled: 0, duplicates: 0, limited: 0, typed: 0, typedMs: 0, savedMs: 0, reads: 0, since: Date.now() };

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
  cache = { ...DEFAULTS, ...saved };
  if (!PROFILES[cache.mode]) cache.mode = DEFAULTS.mode;
  return cache;
}

function save(patch) {
  const next = { ...load(), ...patch };
  if (!PROFILES[next.mode]) next.mode = DEFAULTS.mode;
  cache = next;
  try {
    if (!fs.existsSync(DB_PATH)) fs.mkdirSync(DB_PATH, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(next, null, 2), 'utf8');
    return true;
  } catch (e) {
    console.error('[humanize] save error:', e.message);
    return false;
  }
}

function settings() {
  return { ...load() };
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
const MATH = { bold: [0x1d5d4, 0x1d5ee], mono: [0x1d670, 0x1d68a], italic: [0x1d63c, 0x1d656] };
function styleText(str, font) {
  const text = String(str || '');
  if (!font || font === 'plain') return text;
  let out = '';
  for (const ch of text) {
    const lower = ch.toLowerCase();
    if (font === 'smallcaps') { out += /[a-z]/.test(lower) ? SMALLCAPS[lower] : ch; continue; }
    const base = MATH[font];
    if (!base) { out += ch; continue; }
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) out += String.fromCodePoint(base[0] + c - 65);
    else if (c >= 97 && c <= 122) out += String.fromCodePoint(base[1] + c - 97);
    else out += ch;
  }
  return out;
}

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
  if (content && typeof content === 'object') content = scrubLinks(content);
  const mark = styleText(String(cfg.watermark || '').trim().slice(0, 60), cfg.markFont);
  if (!mark || !content || typeof content !== 'object') return content;
  if (NEVER_MARK.some((k) => k in content)) return content;

  // Menus made of buttons or lists: use the footer line.
  if (['buttons', 'templateButtons', 'sections', 'listMessage'].some((k) => k in content)) {
    const f = String(content.footer || '');
    if (f.includes(mark)) return content;
    return { ...content, footer: f ? `${f} \u00b7 ${mark}` : mark };
  }

  const hasText = typeof content.text === 'string' && content.text.trim();
  const hasMedia = MEDIA_KEYS.some((k) => k in content);
  if (!hasText && !hasMedia) return content;

  // Edited messages: WhatsApp ignores cards on an edit, so the tag has to live in the text.
  // It joins the bot's own "> footer" quote block when there is one, so it reads as one signature.
  if ('edit' in content && hasText) {
    const body = content.text;
    if (body.includes(mark)) return content;
    const last = body.trimEnd().split('\n').pop();
    const sep = last.startsWith('>') ? '\n' : '\n\n';
    return { ...content, text: `${body.trimEnd()}${sep}> ${mark}` };
  }

  if (cfg.markStyle === 'badge' || cfg.markStyle === 'card') {
    // Badge style: ONE small card on the bubble. Bold title = the tag, grey line = who sent it,
    // ladybug thumbnail on the left. contextInfo.externalAdReply is a card, not text, so it cannot
    // be selected or copied. It sits on the bubble, not in the timestamp row (the protocol gives
    // bots no way to write beside the time).
    const ci = content.contextInfo || {};
    const old = ci.externalAdReply;
    if (old && old.title === mark) return content; // already marked
    const sub = old ? [old.title, old.body].filter(Boolean).join(' \u00b7 ') : 'Ladybug Mini \u00b7 Ntandomods';
    const card = {
      ...(old || {}),
      title: mark,
      body: sub.slice(0, 80),
      mediaType: 1,
      thumbnail: (old && old.thumbnail) || THUMB,
      showAdAttribution: false,
      renderLargerThumbnail: false,
    };
    if (cfg.link) { card.sourceUrl = cfg.link; card.mediaUrl = cfg.link; }
    return { ...content, contextInfo: { ...ci, externalAdReply: card } };
  }

  const key = hasText ? 'text' : (typeof content.caption === 'string' && content.caption.trim() ? 'caption' : null);
  if (!key) {
    // media without a caption: only visual media can carry one
    if (['image', 'video', 'document'].some((k) => k in content)) return { ...content, caption: mark };
    return content;
  }
  const body = content[key];
  if (body.startsWith(mark) || body.endsWith(mark)) return content;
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
      if (isEnabled() && !isSystemJid(jid)) content = applyWatermark(content);
    } catch (_) { /* tagging must never stop a send */ }
    return orig(jid, content, options);
  };
  sock.__lbMarked = true;
  return sock;
}

/** What the bot would "be doing" for this payload: composing, recording or nothing. */
function presenceFor(content) {
  if (!content || typeof content !== 'object') return null;
  if (NO_TYPING_KEYS.some((k) => k in content)) return null;
  if (content.audio) return content.ptt ? 'recording' : null;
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

// ---- quiet hours: more human (slower) pacing at night, never a refusal ----
function inQuiet(q, date = new Date()) {
  if (!q || !q.from || !q.to) return false;
  const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  const cur = date.getHours() * 60 + date.getMinutes();
  const a = toMin(q.from), b = toMin(q.to);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}
function effectiveMode(cfg = load()) {
  return inQuiet(cfg.quiet) ? 'natural' : cfg.mode;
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

    if (cfg.dedupe && isDuplicate(msg.key.id)) { stats.duplicates++; return false; }

    if (!info.isOwner && overLimit(info.sender || msg.key.participant || jid, cfg.limit)) {
      stats.limited++;
      const who = info.sender || jid;
      if (Date.now() - (warned.get(who) || 0) > WINDOW) {
        warned.set(who, Date.now());
        if (warned.size > 2000) warned.clear();
        sock.sendMessage(jid, { text: '⏳ Easy there, one at a time please.' }, { quoted: msg }).catch(() => {});
      }
      return false;
    }

    stats.handled++;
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

function humanizeSocket(sock) {
  if (!sock || typeof sock.sendMessage !== 'function') return sock;
  const existing = proxies.get(sock);
  if (existing) return existing;

  const proxy = Object.create(sock);
  proxy.sendMessage = async (jid, content, options) => {
    if (!isEnabled() || isSystemJid(jid)) return sock.sendMessage(jid, content, options);
    const cfg = load();
    content = applyWatermark(content, cfg);
    const kind = cfg.typing ? presenceFor(content) : null;
    if (!kind) return sock.sendMessage(jid, content, options);

    const mode = effectiveMode(cfg);
    const p = PROFILES[mode] || PROFILES.fast;
    const state = chatState(jid);

    // Serialise per chat so quick bursts stay in order with a human-sized gap.
    const run = async () => {
      const started = state.at || Date.now();
      const target = kind === 'recording' ? p.maxType / 2 : typingTarget(textOf(content), mode);
      const alreadySpent = Date.now() - started;
      const sinceLast = Date.now() - state.last;
      const wait = Math.max(target - alreadySpent, p.gap - sinceLast, 0);

      stats.savedMs += Math.min(alreadySpent, target);
      if (wait > 0) {
        stats.typed++; stats.typedMs += wait;
        await safePresence(sock, kind, jid);
        await sleep(wait);
      }
      try {
        return await sock.sendMessage(jid, content, options);
      } finally {
        state.last = Date.now();
        state.at = 0; // the next send in this burst counts from now, not from the command start
        safePresence(sock, 'paused', jid);
      }
    };

    const result = state.tail.then(run, run);
    state.tail = result.catch(() => {});
    return result;
  };

  proxies.set(sock, proxy);
  return proxy;
}

module.exports = {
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
  styleText,
  scrubLinks,
  markSocket,
  onIncoming,
  getStats,
  isDuplicate,
  overLimit,
  inQuiet,
  humanizeSocket,
  _reset: () => {
    cache = null;
    chats.clear(); seen.clear(); hits.clear(); warned.clear();
  },
};
