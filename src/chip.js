/**
 * Ladybug Chip (v1.6): one call, whole stack.
 *
 *   const { chip } = require('ladybug-micro');
 *   sock = chip(sock);                              // auto-detects Baileys / whatsapp-web.js, advanced profile
 *   sock = chip(sock, { profile: 'bank' });         // regulated preset, locks on, daily cap, stricter circuit breaker
 *   sock.chip.onIncoming(msg);                      // call when a command starts
 *   sock.chip.doctor();                             // health check: what is on, what is risky, what to fix
 *
 * Profiles pick the preset AND the guard (circuit breaker, daily cap, gap) together, so nobody has to
 * learn twenty settings first. Everything stays zero-dependency, no network, no files beyond settings.
 */
const h = require('./humanize');
const guard = require('./guard');
const adapters = require('./adapters');
const autopilot = require('./autopilot');
const plus = require('./plus');
const premiumMark = require('./premiummark');

/** audience -> preset + guard + extras. Aliases are for people who do not know the preset names. */
const PROFILES = {
  student:  { preset: 'personal',  guard: { failLimit: 5, cooldownMs: 90000, dailyCap: 300, minGapMs: 1500 }, spin: true,  note: 'Light and fast: small daily cap protects a personal number.' },
  business: { preset: 'business',  guard: { failLimit: 6, cooldownMs: 60000, dailyCap: 2000, minGapMs: 1000 }, spin: true, note: 'Natural pacing, audit trail on, duplicate guard locked.' },
  bank:     { preset: 'regulated', guard: { failLimit: 3, cooldownMs: 120000, dailyCap: 5000, minGapMs: 2000 }, spin: false, note: 'Locks on, AI disclosure cannot be removed, no text variation. Use the official WhatsApp Business Platform in production.' },
  unlimited: { preset: 'advanced', guard: { failLimit: 6, cooldownMs: 60000, dailyCap: 0, minGapMs: 0 }, spin: true, unlimited: true, note: 'No flood limit, no per-chat limit, no daily cap, no warm-up. Duplicate guard, circuit breaker and AI tag stay on.' },
  advanced: { preset: 'advanced',  guard: { failLimit: 6, cooldownMs: 60000, dailyCap: 0, minGapMs: 0 },        spin: true,  note: 'Full feature set, no daily cap.' },
};
const ALIAS = { max: 'unlimited', nolimit: 'unlimited', personal: 'student', school: 'student', shop: 'business', company: 'business', regulated: 'bank', lender: 'bank', insurer: 'bank', full: 'advanced', default: 'advanced' };

function profileOf(name) {
  const k = String(name || 'advanced').toLowerCase();
  const key = PROFILES[k] ? k : ALIAS[k];
  if (!key) throw new Error(`unknown profile "${name}". Use: ${Object.keys(PROFILES).join(', ')}`);
  return { key, ...PROFILES[key] };
}

/** Wrap sendMessage so the guard sits in front of every send: delays on trouble, never silently drops. */
function guarded(client, g, useSpin) {
  const orig = client.sendMessage.bind(client);
  const send = async (jid, content, opts) => {
    const wait = g.before(jid);                         // throws DAILY_CAP once the cap is reached
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    let c = content;
    if (useSpin && c && typeof c === 'object' && typeof c.text === 'string') c = { ...c, text: guard.spin(c.text) };
    else if (useSpin && typeof c === 'string') c = guard.spin(c);
    try { const r = await orig(jid, c, opts); g.ok(); return r; } catch (e) { g.fail(); throw e; }
  };
  client.sendMessage = send;
  return client;
}

/** Health check. Returns { ok, warnings[], info{} }, readable by people and by scripts. */
function doctor(state) {
  const cfg = h.settings();
  const warnings = [];
  if (!cfg.enabled) warnings.push('Pacing is OFF: replies go out instantly, which is the easiest pattern to flag.');
  if (!cfg.dedupe) warnings.push('Duplicate guard is off: a message delivered twice will run twice.');
  if (cfg.preset === 'regulated' && !process.env.WHATSAPP_BUSINESS_PLATFORM) warnings.push('Regulated profile: confirm production traffic runs on the official WhatsApp Business Platform and get legal review.');
  if (!state.guard.dailyCap && state.profile !== 'advanced') warnings.push('No daily cap set.');
  if (cfg.preset !== 'personal' && !cfg.audit) warnings.push('Audit trail is off.');
  const gs = state.guard.stats();
  if (gs.circuitOpen) warnings.push('Circuit breaker is open: sends are being delayed because of recent failures.');
  if (state.guard.dailyCap && gs.sentToday >= state.guard.dailyCap * 0.9) warnings.push(`Daily cap nearly used (${gs.sentToday}/${state.guard.dailyCap}).`);
  return {
    ok: warnings.length === 0,
    warnings,
    info: { version: h.VERSION, profile: state.profile, preset: cfg.preset, mode: cfg.mode, limit: cfg.limit, adapter: state.adapter, guard: gs, stats: h.getStats ? h.getStats() : null },
  };
}

/**
 * chip(client, opts)
 *   opts.profile  student | business | bank | advanced (default advanced)
 *   opts.adapter  'baileys' | 'wwebjs' | 'generic' (default auto)
 *   opts.generic  { sendText, setTyping, markRead } for adapter 'generic'
 *   opts.guard    overrides for the guard limits
 *   opts.spin     force spintax on/off
 */
function chip(client, opts = {}) {
  const p = profileOf(opts.profile);
  if ((opts.unlimited || p.unlimited) && p.preset === 'regulated') throw new Error('unlimited is not available on the bank profile: its limits are locked by design');
  h.applyPreset(p.preset);
  if (opts.unlimited || p.unlimited) h.save({ limit: 0, chatLimit: 0, warmup: false });
  // any bot, not only Ladybug: a client with just sendMessage(jid, text) still works
  if (!opts.adapter && adapters.detect(client) === 'generic' && !opts.generic && client && typeof client.sendMessage === 'function') {
    opts = { ...opts, generic: { sendText: (j, t, o) => client.sendMessage(j, t, o), setTyping: client.setTyping && ((j, t) => client.setTyping(j, t)), markRead: client.markRead && ((k) => client.markRead(k)) } };
  }
  const kind = opts.adapter || (opts.generic ? 'generic' : undefined);
  // Premium watermark wraps the raw client first, so it runs AFTER the core watermark
  // inside humanizeSocket and cleanly replaces it.
  let rawBase = client;
  if (opts.premiumMark !== false) {
    try { rawBase = premiumMark.wrap(client); } catch (_) { rawBase = client; }
  }
  const wrapped = adapters.wrap(rawBase, kind, opts.generic);
  const g = new guard.Guard({ ...p.guard, ...(opts.guard || {}) });
  const useSpin = opts.spin !== undefined ? !!opts.spin : p.spin;
  const target = wrapped.sendMessage ? wrapped : null;
  if (target) guarded(target, g, useSpin);
  else if (typeof wrapped.send === 'function') {            // generic adapter exposes .send()
    const orig = wrapped.send;
    wrapped.send = async (jid, text, o) => {
      const wait = g.before(jid);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try { const r = await orig(jid, useSpin ? guard.spin(text) : text, o); g.ok(); return r; } catch (e) { g.fail(); throw e; }
    };
  }
  const state = { profile: p.key, adapter: kind || adapters.detect(client), guard: g };
  // Self-healing delivery: failed audio/menu/media sends fall back to plain text, and
  // commands can run under the watchdog with wrapped.autopilot.run(...).
  if (opts.autopilot !== false) {
    try { autopilot.install(wrapped, opts.autopilot || {}); } catch (_) { /* optional layer */ }
  }
  // Plus layer (pause, per-chat overrides, doctor): wraps outside the pacing proxy so a
  // paused chat or an off chat skips pacing completely.
  if (opts.plus !== false) {
    try { plus.wrap(wrapped, rawBase); } catch (_) { /* optional layer */ }
  }
  const out = wrapped;
  out.chip = {
    profile: p.key,
    note: p.note,
    guard: g,
    onIncoming: (msg, info) => (wrapped.micro || {}).onIncoming && plus.onIncoming(wrapped, msg, info),
    plus: { pause: plus.pause, resume: plus.resume, chatSet: plus.chatSet, chatList: plus.chatList, isPaused: plus.isPaused, doctor: () => plus.doctor(out) },
    premiumMark: { render: () => premiumMark.render(h.load()), theme: (name, extra) => h.save(premiumMark.theme(name, extra || {})) },
    run: (msg, name, execute, extra, runOpts) => autopilot.run(out, msg, name, execute, extra, runOpts),
    doctor: () => doctor(state),
    switch: (name) => { const n = profileOf(name); h.applyPreset(n.preset); if (n.unlimited) h.save({ limit: 0, chatLimit: 0, warmup: false }); state.profile = n.key; Object.assign(g, n.guard); return n.key; },
  };
  return out;
}

chip.PROFILES = PROFILES;
chip.profileOf = profileOf;
chip.doctor = doctor;
module.exports = chip;
