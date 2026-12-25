/**
 * Ladybug Micro autopilot (v1.7) - self-healing delivery + command watchdog.
 *
 * Some WhatsApp clients quietly reject rich payloads (voice notes, audio, buttons,
 * menus, ad-card text) or a command throws before it sends anything. Autopilot sits
 * on the socket and makes sure something visible always goes out:
 *
 *   - sendMessage is wrapped: a failed audio/voice payload is retried as normal
 *     audio, then as a document, then as text; a failed button/list/interactive
 *     menu falls back to its plain text; media with a caption falls back to the
 *     caption; branded text with contextInfo falls back to plain text.
 *   - Every command runs through run(): if it throws, or finishes without sending
 *     any visible message, it is retried once and then answered with a short
 *     fallback notice instead of silent nothing.
 *
 * Zero dependencies, no network, no files, no environment reads.
 */
const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

const SKIP_KEYS = ['react', 'delete', 'edit', 'forward', 'pollUpdate', 'protocolMessage', 'presence', 'markRead', 'pin', 'unpin', 'star'];
const MEDIA_KEYS = ['image', 'video', 'audio', 'document', 'sticker'];
const INTERACTIVE_KEYS = ['buttons', 'templateButtons', 'interactiveButtons', 'sections', 'listMessage', 'interactiveMessage', 'templateMessage', 'carousel'];

const DEFAULTS = {
  retries: 1,          // one attempt: retrying a send can duplicate messages and raise ban risk
  retryDelayMs: 400,   // pause between retries
  fallback: true,      // try safer payloads when the original fails
  graceMs: 1200,       // wait this long after a command finishes before calling it silent
  retrySilent: true,   // run a silent command once more before sending a notice
  notice: true,        // send a fallback notice when a command produced nothing
  commandTimeoutMs: 0, // optional cap on a single command run (0 = no cap)
};

function isVisible(content) {
  if (typeof content === 'string') return content.trim().length > 0;
  if (!content || typeof content !== 'object') return false;
  if (SKIP_KEYS.some((k) => k in content)) return false;
  if (typeof content.text === 'string' && content.text.trim()) return true;
  if (MEDIA_KEYS.some((k) => k in content)) return true;
  if (INTERACTIVE_KEYS.some((k) => k in content)) return true;
  return ['poll', 'location', 'contacts', 'contactsArray', 'contact', 'album'].some((k) => k in content);
}

function labelsFromButtons(list) {
  if (!Array.isArray(list)) return [];
  return list.map((b) => {
    if (typeof b === 'string') return b;
    if (!b || typeof b !== 'object') return '';
    return b.text || b.title || b.displayText || b.buttonText?.displayText || b.name || '';
  }).filter(Boolean);
}

function labelsFromSections(sections) {
  const out = [];
  if (!Array.isArray(sections)) return out;
  for (const s of sections) {
    if (s?.title) out.push(String(s.title));
    for (const r of s?.rows || []) {
      if (r?.title) out.push(r.title + (r.description ? ' - ' + r.description : ''));
    }
  }
  return out;
}

/** Human-readable text for any payload, used to build plain-text fallbacks. */
function textOf(content) {
  if (typeof content === 'string') return content.trim();
  if (!content || typeof content !== 'object') return '';
  const direct = content.text || content.caption || content.title || content.description || content.body || '';
  const parts = [];
  if (String(direct).trim()) parts.push(String(direct).trim());
  const interactive = INTERACTIVE_KEYS.some((k) => k in content);
  if (interactive) {
    const labels = [
      ...labelsFromButtons(content.buttons),
      ...labelsFromButtons(content.templateButtons),
      ...labelsFromButtons(content.interactiveButtons),
      ...labelsFromSections(content.sections),
    ];
    if (labels.length) parts.push(labels.join(' · '));
  }
  if (!parts.length && content.footer) parts.push(String(content.footer));
  return parts.join('\n\n').trim();
}

function hasInteractive(content) {
  return content && typeof content === 'object' && INTERACTIVE_KEYS.some((k) => k in content);
}

/**
 * Ordered list of payloads to try: the original first, then progressively simpler
 * shapes that every WhatsApp build can display.
 */
function stripInternal(content) {
  if (!content || typeof content !== 'object' || Buffer.isBuffer(content)) return content;
  const out = {};
  for (const [k, v] of Object.entries(content)) {
    if (k.startsWith('_')) continue;
    out[k] = v;
  }
  return out;
}

function attemptsFor(content, opts = {}) {
  const out = [];
  const seen = new Set();
  const add = (payload, tag) => {
    if (payload == null) return;
    if (seen.has(tag)) return;
    seen.add(tag);
    out.push(stripInternal(payload));
  };
  add(content, 'original');
  if (!opts.fallback) return out;
  if (!content || typeof content !== 'object') return out;

  // Interactive menus/buttons: fall back to a plain text card with the labels listed.
  if (hasInteractive(content)) {
    const t = textOf(content);
    if (t) add({ text: t }, 'text:interactive');
  }

  // Media payloads.
  if ('audio' in content) {
    if (content.ptt) add({ ...content, ptt: false }, 'audio:no-ptt');
    add({
      document: content.audio,
      mimetype: content.mimetype || 'audio/mpeg',
      fileName: content.fileName || content.filename || 'audio.mp3',
      caption: content.caption,
    }, 'audio:document');
    add({ text: content.caption ? `${content.caption}\n\n🎧 The audio could not be played here. Please try again.` : '🎧 The audio could not be played here. Please try again.' }, 'audio:text');
  }

  if ('video' in content) {
    const cap = content.caption || '';
    add({
      document: content.video,
      mimetype: content.mimetype || 'video/mp4',
      fileName: content.fileName || content.filename || 'video.mp4',
      caption: cap || undefined,
    }, 'video:document');
    add({ text: cap ? `${cap}\n\n🎬 The video could not be displayed here.` : '🎬 The video could not be displayed here.' }, 'video:text');
  }

  if ('image' in content) {
    const cap = content.caption || '';
    add({ text: cap || '🖼️ The image could not be displayed here.' }, 'image:text');
  }

  if ('sticker' in content) {
    add({ text: '🩹 The sticker could not be displayed here.' }, 'sticker:text');
  }

  if ('document' in content && !('audio' in content) && !('video' in content)) {
    const cap = content.caption || '';
    const name = content.fileName || content.filename || '';
    add({ text: cap || `📄 ${name ? name + ' could not be' : 'The document could not be'} displayed here.` }, 'document:text');
  }

  // Branded/rich text: a client that rejects the ad card still gets the words.
  if (typeof content.text === 'string' && content.text.trim() && content.contextInfo) {
    const plain = { ...content };
    delete plain.contextInfo;
    add(plain, 'text:plain');
  }

  // Generic text-bearing payload (e.g. caption-only shapes we did not name).
  if (!out.some((p) => typeof p === 'object' && typeof p.text === 'string' && p.text.trim())) {
    const t = textOf(content);
    if (t) add({ text: t }, 'text:generic');
  }
  return out;
}

function makeController(sock, opts) {
  const o = { ...DEFAULTS, ...(opts || {}) };
  const stats = { healed: 0, fallbacks: 0, silent: 0, retried: 0, errors: 0, failed: 0, sends: 0, commands: 0 };
  const active = [];
  const controller = {
    opts: o,
    stats,
    active,
    doctor() {
      const warnings = [];
      if (!o.fallback) warnings.push('Autopilot fallbacks are off: failed audio/menu/media sends are not retried as plain text.');
      if (!o.retrySilent) warnings.push('Silent-command retry is off: a command that sends nothing stays silent.');
      if (stats.failed) warnings.push(`${stats.failed} send(s) failed even after fallbacks.`);
      return { ok: warnings.length === 0, warnings, info: { version: '1.7.0', stats: { ...stats }, opts: { ...o } } };
    },
    config(patch) { Object.assign(o, patch || {}); return { ...o }; },
  };

  const orig = typeof sock.sendMessage === 'function' ? sock.sendMessage.bind(sock) : null;
  if (orig) {
    sock.sendMessage = async (jid, content, options) => {
      if (content && typeof content === 'object' && SKIP_KEYS.some((k) => k in content)) {
        return orig(jid, stripInternal(content), options);
      }
      const attempts = attemptsFor(content, o);
      let lastErr = null;
      for (let i = 0; i < attempts.length; i++) {
        const payload = attempts[i];
        const tries = i === 0 ? Math.max(1, o.retries) : 1;
        for (let t = 0; t < tries; t++) {
          try {
            const res = await orig(jid, payload, options);
            if (res === false || res === null) throw new Error('send returned no message');
            stats.sends++;
            if (i > 0) stats.fallbacks++;
            if (isVisible(content)) {
              for (const ctx of active) {
                if (ctx.chat === jid || active.length === 1) ctx.sends++;
              }
            }
            return res;
          } catch (e) {
            lastErr = e;
            if (e && e.code === 'DAILY_CAP') throw e;
            if (t + 1 < tries && o.retryDelayMs > 0) await sleep(o.retryDelayMs);
          }
        }
      }
      stats.failed++;
      throw lastErr || new Error('send failed');
    };
  }
  return controller;
}

/** Wrap a socket once. Returns the same socket with `.autopilot` attached. */
function install(sock, opts = {}) {
  if (!sock || typeof sock !== 'object') return sock;
  if (sock.__microAutopilot) {
    if (opts && Object.keys(opts).length) sock.__microAutopilot.config(opts);
    return sock;
  }
  const controller = makeController(sock, opts);
  try {
    Object.defineProperty(sock, '__microAutopilot', { value: controller, configurable: true, enumerable: false });
    Object.defineProperty(sock, 'autopilot', { value: controller, configurable: true, enumerable: false });
  } catch (_) {
    sock.__microAutopilot = controller;
    sock.autopilot = controller;
  }
  return sock;
}

function withTimeout(fn, ms) {
  if (!ms) return fn();
  return Promise.race([
    fn(),
    new Promise((_, reject) => setTimeout(() => { const e = new Error(`command timed out after ${ms} ms`); e.code = 'COMMAND_TIMEOUT'; reject(e); }, ms)),
  ]);
}

/**
 * Run one command under the watchdog.
 *   execute: () => command.execute(...)
 * Returns { ok, healed, silent, retried, error } and never leaves the user with nothing.
 */
async function run(sock, msg, name, execute, extra = {}, opts = {}) {
  if (sock && typeof sock.sendMessage === 'function' && !sock.__microAutopilot) install(sock, opts);
  const ctrl = sock && sock.__microAutopilot;
  const o = { ...DEFAULTS, ...(ctrl ? ctrl.opts : {}), ...opts };
  const chat = msg?.key?.remoteJid || extra?.from || '';
  const label = String(name || 'command');
  const stats = ctrl ? ctrl.stats : { healed: 0, silent: 0, retried: 0, errors: 0 };
  if (ctrl) ctrl.stats.commands++;
  try { require('./report').noteCommand(label); } catch (_) { /* optional daily report */ }
  const active = ctrl ? ctrl.active : [];
  const send = (payload) => sock.sendMessage(chat, payload, { quoted: msg });

  const attempt = async () => {
    const ctx = { chat, name: label, sends: 0, at: Date.now() };
    active.push(ctx);
    let result, error = null;
    try {
      result = await withTimeout(() => execute(), o.commandTimeoutMs);
    } catch (e) {
      error = e;
    }
    if (ctx.sends === 0 && o.graceMs > 0) await sleep(o.graceMs);
    const idx = active.indexOf(ctx);
    if (idx !== -1) active.splice(idx, 1);
    return { result, error, sends: ctx.sends };
  };

  let r = await attempt();
  if (!r.error && r.sends > 0) return { ok: true, healed: false };

  if (r.error) {
    stats.errors++; try { require('./report').noteError(); } catch (_) { /* optional */ }
    if (r.sends > 0) return { ok: false, error: r.error.message || String(r.error) };
    try {
      await send({ text: `⚠️ *${label}* failed: ${String(r.error.message || r.error).slice(0, 200)}\n\nPlease try again.` });
      stats.healed++;
      return { ok: false, healed: true, error: r.error.message || String(r.error) };
    } catch (e) {
      throw r.error;
    }
  }

  // Silent command: no error, but nothing visible was sent.
  stats.silent++;
  if (o.retrySilent) {
    stats.retried++;
    r = await attempt();
    if (r.error) {
      stats.errors++; try { require('./report').noteError(); } catch (_) { /* optional */ }
      try {
        await send({ text: `⚠️ *${label}* failed on retry: ${String(r.error.message || r.error).slice(0, 200)}` });
        stats.healed++;
        return { ok: false, healed: true, retried: true, error: r.error.message || String(r.error) };
      } catch (_) { throw r.error; }
    }
    if (r.sends > 0) {
      stats.healed++;
      return { ok: true, healed: true, retried: true };
    }
  }
  if (o.notice) {
    try {
      await send({ text: `⚠️ *${label}* finished without a visible reply. Please try again, or send *${(o.prefix || '.')}menu* to see commands.` });
      stats.healed++;
    } catch (_) { /* nothing else we can do */ }
  }
  return { ok: true, healed: true, silent: true, retried: o.retrySilent };
}

module.exports = { install, run, attemptsFor, textOf, isVisible, stripInternal, DEFAULTS };
