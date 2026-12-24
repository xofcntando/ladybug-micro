/**
 * Outbound safety layer — keeps the bot's sends renderable on Android and
 * reduces WhatsApp ban risk.
 *
 *   - strips internal flags (__noSplit, __allowCard, any _-prefixed key)
 *   - removes caption without media, footer on non-interactive payloads,
 *     and externalAdReply cards unless explicitly allowed
 *   - never sends to @broadcast / status@broadcast / @newsletter
 *   - per-chat pacing: jittered minimum gap (1.2-2s) + 20 msgs/min cap, queued
 *   - global cap: 60 msgs/min per bot
 *   - suppresses identical replies to the same chat within 60 seconds
 *   - logs a warning as daily outbound volume grows
 *
 * All limits can be overridden through env vars (SAFE_SEND_*) or install opts.
 */

const MEDIA_KEYS = ['image', 'video', 'audio', 'document', 'sticker'];
const INTERACTIVE_KEYS = ['buttons', 'templateButtons', 'interactiveButtons', 'sections', 'listMessage', 'interactiveMessage', 'templateMessage', 'carousel'];
const ACTION_KEYS = ['react', 'delete', 'edit', 'poll', 'pollUpdate', 'forward', 'protocolMessage', 'presence', 'markRead', 'pin', 'unpin', 'star', 'disappearingMessagesInChat', 'groupInvite'];

const DEFAULTS = {
  minGapMs: 1200,
  maxGapMs: 2000,
  chatPerMinute: 20,
  globalPerMinute: 60,
  duplicateWindowMs: 60000,
  dailyWarnEvery: 1000,
};

function envNumber(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function optionsFromEnv(overrides = {}) {
  return {
    ...DEFAULTS,
    minGapMs: envNumber('SAFE_SEND_MIN_GAP_MS', DEFAULTS.minGapMs),
    maxGapMs: envNumber('SAFE_SEND_MAX_GAP_MS', DEFAULTS.maxGapMs),
    chatPerMinute: envNumber('SAFE_SEND_CHAT_MAX_PER_MIN', DEFAULTS.chatPerMinute),
    globalPerMinute: envNumber('SAFE_SEND_GLOBAL_MAX_PER_MIN', DEFAULTS.globalPerMinute),
    duplicateWindowMs: envNumber('SAFE_SEND_DUP_WINDOW_MS', DEFAULTS.duplicateWindowMs),
    dailyWarnEvery: envNumber('SAFE_SEND_DAILY_WARN_EVERY', DEFAULTS.dailyWarnEvery),
    ...overrides,
  };
}

function isBlockedJid(jid) {
  if (!jid || typeof jid !== 'string') return true;
  return jid.includes('@broadcast') || jid.includes('status.broadcast') || jid.includes('@newsletter');
}

function isAction(content) {
  return !!content && typeof content === 'object' && ACTION_KEYS.some((k) => k in content);
}

/**
 * Clean a payload so every WhatsApp build can render it and no internal flag
 * leaks into Baileys. Plain text stays exactly `{ text }` (plus mentions).
 */
function sanitizePayload(content) {
  if (!content || typeof content !== 'object' || Buffer.isBuffer(content)) return content;
  const allowCard = content.__allowCard === true || process.env.LADYBUG_BRAND === '1';
  const out = {};
  for (const [k, v] of Object.entries(content)) {
    if (k.startsWith('_')) continue; // __noSplit, __allowCard, other internal flags
    if (v === undefined) continue;
    out[k] = v;
  }
  const hasMedia = MEDIA_KEYS.some((k) => k in out);
  if (!hasMedia && 'caption' in out) delete out.caption;

  const interactive = INTERACTIVE_KEYS.some((k) => k in out);
  if (!interactive && 'footer' in out) delete out.footer;

  if (out.contextInfo && typeof out.contextInfo === 'object') {
    const ci = { ...out.contextInfo };
    if (ci.externalAdReply && !allowCard) delete ci.externalAdReply;
    delete ci.messageContextInfo;
    delete ci.deviceSentMessage;
    if (!Object.keys(ci).length) delete out.contextInfo;
    else out.contextInfo = ci;
  }
  // These belong to the protocol envelope, never a command payload.
  delete out.messageContextInfo;
  delete out.deviceSentMessage;
  return out;
}

function textForHash(content) {
  if (!content || typeof content !== 'object') return '';
  const text = typeof content.text === 'string' ? content.text : (typeof content.caption === 'string' ? content.caption : '');
  if (!text.trim()) return '';
  const media = MEDIA_KEYS.find((k) => k in content);
  let mediaTag = '';
  if (media) {
    const v = content[media];
    mediaTag = typeof v === 'string' ? v.slice(0, 64) : (v && v.url ? String(v.url) : media);
  }
  return `${text}\u0000${mediaTag}`;
}

function makeState() {
  return {
    chat: new Map(), // jid -> { tail, times: [], lastAt }
    globalTimes: [],
    dup: new Map(), // jid|text -> at
    stats: { sent: 0, blocked: 0, duplicates: 0, paced: 0, today: 0, day: '' },
    warnedDay: 0,
  };
}

function sleep(ms) {
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

function pruneTimes(list, now) {
  while (list.length && now - list[0] >= 60000) list.shift();
  return list;
}

/**
 * Wrap a Baileys socket's sendMessage. Safe to call once per socket; repeated
 * calls return the same socket.
 */
function install(sock, overrides = {}) {
  if (!sock || typeof sock.sendMessage !== 'function') return sock;
  if (sock.__safeSend) return sock;
  const opts = optionsFromEnv(overrides);
  const state = makeState();
  const orig = sock.sendMessage.bind(sock);

  const send = async (jid, content, options) => {
    const target = typeof jid === 'string' ? jid : '';
    if (isBlockedJid(target)) {
      state.stats.blocked++;
      return { key: { id: `blocked-${Date.now()}` } };
    }

    const payload = sanitizePayload(content);
    if (isAction(payload)) {
      state.stats.sent++;
      return orig(jid, payload, options);
    }

    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    if (state.stats.day !== day) { state.stats.day = day; state.stats.today = 0; state.warnedDay = 0; }

    // Suppress identical replies to the same chat within the window.
    const text = textForHash(payload);
    if (text && opts.duplicateWindowMs > 0) {
      const key = `${target}\u0001${text}`;
      const last = state.dup.get(key) || 0;
      if (now - last < opts.duplicateWindowMs) {
        state.stats.duplicates++;
        return { key: { id: `dup-${now}` } };
      }
      state.dup.set(key, now);
      if (state.dup.size > 3000) {
        for (const [k, at] of state.dup) if (now - at > opts.duplicateWindowMs) state.dup.delete(k);
      }
    }

    const chat = state.chat.get(target) || { tail: Promise.resolve(), times: [], lastAt: 0 };
    state.chat.set(target, chat);
    if (state.chat.size > 2000) {
      for (const [k, v] of state.chat) {
        if (now - (v.lastAt || 0) > 10 * 60000 && state.chat.size > 1000) state.chat.delete(k);
      }
    }

    const run = async () => {
      // Wait for the per-chat gap, per-chat minute cap and global minute cap.
      for (let guard = 0; guard < 20; guard += 1) {
        const t = Date.now();
        let wait = 0;
        if (chat.lastAt && opts.minGapMs > 0) {
          const gap = opts.minGapMs + Math.random() * Math.max(0, opts.maxGapMs - opts.minGapMs);
          const due = chat.lastAt + gap;
          if (due > t) wait = Math.max(wait, due - t);
        }
        pruneTimes(chat.times, t);
        if (opts.chatPerMinute > 0 && chat.times.length >= opts.chatPerMinute) {
          wait = Math.max(wait, chat.times[0] + 60000 - t);
        }
        pruneTimes(state.globalTimes, t);
        if (opts.globalPerMinute > 0 && state.globalTimes.length >= opts.globalPerMinute) {
          wait = Math.max(wait, state.globalTimes[0] + 60000 - t);
        }
        if (wait <= 0) break;
        state.stats.paced++;
        await sleep(Math.min(wait, 60000));
      }
      const t = Date.now();
      chat.times.push(t);
      state.globalTimes.push(t);
      chat.lastAt = t;
      state.stats.sent++;
      state.stats.today++;
      if (opts.dailyWarnEvery > 0 && state.stats.today > 0 && state.stats.today % opts.dailyWarnEvery === 0 && state.warnedDay !== state.stats.today) {
        state.warnedDay = state.stats.today;
        console.warn(`[safe-send] ${state.stats.today} outbound messages today — high volume increases WhatsApp ban risk.`);
      }
      return orig(jid, payload, options);
    };

    const result = chat.tail.then(run, run);
    chat.tail = result.catch(() => {});
    return result;
  };

  sock.sendMessage = send;
  try {
    Object.defineProperty(sock, '__safeSend', { value: { opts, state, sanitizePayload }, enumerable: false, configurable: true });
  } catch (_) {
    sock.__safeSend = { opts, state, sanitizePayload };
  }
  return sock;
}

function reset(sock) {
  const meta = sock && sock.__safeSend;
  if (!meta) return;
  meta.state.chat.clear();
  meta.state.globalTimes.length = 0;
  meta.state.dup.clear();
  meta.state.stats.sent = 0;
  meta.state.stats.paced = 0;
  meta.state.stats.duplicates = 0;
  meta.state.stats.today = 0;
}

module.exports = {
  DEFAULTS,
  optionsFromEnv,
  isBlockedJid,
  sanitizePayload,
  textForHash,
  install,
  reset,
};
