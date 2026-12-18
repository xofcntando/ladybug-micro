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

const DEFAULTS = { enabled: true, mode: 'fast', read: true, typing: true };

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
  const chars = String(text || '').length;
  const raw = (chars / p.cps) * 1000 * jitter;
  return Math.round(Math.min(p.maxType, Math.max(p.minType, raw)));
}

/** What the bot would "be doing" for this payload: composing, recording or nothing. */
function presenceFor(content) {
  if (!content || typeof content !== 'object') return null;
  if (NO_TYPING_KEYS.some((k) => k in content)) return null;
  if (content.audio) return content.ptt ? 'recording' : null;
  if (typeof content.text === 'string' && content.text.trim()) return 'composing';
  if (typeof content.caption === 'string' && content.caption.trim()) return 'composing';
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

/**
 * Call once when a command is about to run. Fire-and-forget: it returns at
 * once and never delays the command.
 */
function onIncoming(sock, msg) {
  try {
    if (!isEnabled() || !msg?.key || msg.key.fromMe) return;
    const jid = msg.key.remoteJid;
    if (isSystemJid(jid)) return;
    const cfg = load();

    chatState(jid).at = Date.now();

    if (cfg.typing) safePresence(sock, 'composing', jid);

    if (cfg.read) {
      setTimeout(() => {
        sock.readMessages([msg.key]).catch(() => {});
      }, readDelay(cfg.mode));
    }
  } catch (_) {
    /* never throw into the handler */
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
    const kind = cfg.typing ? presenceFor(content) : null;
    if (!kind) return sock.sendMessage(jid, content, options);

    const p = PROFILES[cfg.mode] || PROFILES.fast;
    const state = chatState(jid);

    // Serialise per chat so quick bursts stay in order with a human-sized gap.
    const run = async () => {
      const started = state.at || Date.now();
      const target = kind === 'recording' ? p.maxType / 2 : typingTarget(textOf(content), cfg.mode);
      const alreadySpent = Date.now() - started;
      const sinceLast = Date.now() - state.last;
      const wait = Math.max(target - alreadySpent, p.gap - sinceLast, 0);

      if (wait > 0) {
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
  onIncoming,
  humanizeSocket,
  _reset: () => {
    cache = null;
    chats.clear();
  },
};
