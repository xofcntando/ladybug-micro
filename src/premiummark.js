/**
 * Ladybug Micro Premium Watermark (v2.0)
 *
 * A richer watermark layer that sits outside the signed core:
 *   themes, 16 Unicode fonts, 11 frames, emoji badge, tagline, signature,
 *   clock/date stamps, dividers, verified mark and a premium WhatsApp card.
 *
 * Settings live in the same humanize.json file (unknown keys are preserved by the core):
 *   pmEnabled (bool), pmTheme, pmTitle, pmTagline, pmSignature, pmEmoji, pmFont,
 *   pmFrame, pmBadge ('card' | 'text'), pmTime, pmDate, pmUpper, pmBold, pmDivider,
 *   pmVerify, pmLink
 */
const h = require('./humanize');

const THUMB = Buffer.from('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', 'base64');

const FONTS = {
  plain: (t) => t,
  bold: mathAlnum(0x1d400, 0x1d41a, 0x1d7ce),
  mono: mathAlnum(0x1d670, 0x1d68a, 0x1d7f6),
  serif: mathAlnum(0x1d5d4, 0x1d5ee, 0x1d7ec),
  italic: (ch) => { const c = ch.codePointAt(0); if (c === 104) return '\u210e'; if (c >= 65 && c <= 90) return String.fromCodePoint(0x1d434 + (c - 65)); if (c >= 97 && c <= 122) return String.fromCodePoint(0x1d44e + (c - 97)); return ch; },
  script: (ch) => { const c = ch.codePointAt(0); if (c >= 65 && c <= 90) return SCRIPT_U[c - 65]; if (c >= 97 && c <= 122) return SCRIPT_L[c - 97]; return ch; },
  fraktur: (ch) => { const c = ch.codePointAt(0); if (c >= 65 && c <= 90) return FRAKTUR_U[c - 65]; if (c >= 97 && c <= 122) return FRAKTUR_L[c - 97]; return ch; },
  bubble: (ch) => { const c = ch.codePointAt(0); if (c >= 65 && c <= 90) return String.fromCodePoint(0x1f150 + (c - 65)); if (c >= 97 && c <= 122) return String.fromCodePoint(0x1f170 + (c - 97)); return ch; },
  square: (ch) => { const c = ch.codePointAt(0); if (c >= 65 && c <= 90) return String.fromCodePoint(0x1f130 + (c - 65)); if (c >= 97 && c <= 122) return String.fromCodePoint(0x1f130 + (c - 97)); return ch; },
  tiny: (ch) => TINY[ch] || ch,
  inverted: (ch) => { const c = ch.codePointAt(0); if (c >= 65 && c <= 90) return String.fromCodePoint(0x1d5d4 + (c - 65)); if (c >= 97 && c <= 122) return String.fromCodePoint(0x1d5ee + (c - 97)); return ch; },
  wide: (ch) => { const c = ch.codePointAt(0); if (c === 32) return '\u3000'; if (c >= 33 && c <= 126) return String.fromCodePoint(c + 0xfee0); return ch; },
  circled: (ch) => { const c = ch.codePointAt(0); if (c >= 65 && c <= 90) return String.fromCodePoint(0x24b6 + (c - 65)); if (c >= 97 && c <= 122) return String.fromCodePoint(0x24d0 + (c - 97)); if (c >= 49 && c <= 57) return String.fromCodePoint(0x2460 + (c - 49)); if (c === 48) return '\u24ea'; return ch; },
  fullwidth: (ch) => { const c = ch.codePointAt(0); if (c === 32) return '\u3000'; if (c >= 33 && c <= 126) return String.fromCodePoint(c + 0xfee0); return ch; },
  leet: (ch) => LEET[ch.toLowerCase()] || ch,
  smallcaps: (ch) => SMALLCAPS[ch] || ch,
};
const SMALLCAPS = { a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ' };

// Script and fraktur letters have holes in Unicode; explicit tables keep every letter correct.
const SCRIPT_U = [...'𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵'];
const SCRIPT_L = [...'𝒶𝒷𝒸𝒹ℯ𝒻ℊ𝒽𝒾𝒿𝓀𝓁𝓂𝓃ℴ𝓅𝓆𝓇𝓈𝓉𝓊𝓋𝓌𝓍𝓎𝓏'];
const FRAKTUR_U = [...'𝔄𝔅ℭ𝔇𝔈𝔉𝔊ℌℑ𝔍𝔎𝔏𝔐𝔑𝔒𝔓𝔔ℜ𝔖𝔗𝔘𝔙𝔚𝔛𝔜ℨ'];
const FRAKTUR_L = [...'𝔞𝔟𝔠𝔡𝔢𝔣𝔤𝔥𝔦𝔧𝔨𝔩𝔪𝔫𝔬𝔭𝔮𝔯𝔰𝔱𝔲𝔳𝔴𝔵𝔶𝔷'];
const LEET = { a: '4', b: '8', e: '3', g: '6', i: '1', l: '1', o: '0', s: '5', t: '7', z: '2' };
const TINY = { a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', q: 'ᵠ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ' };
const ALL_FONTS = ['smallcaps', 'bold', 'mono', 'italic', 'serif', 'script', 'fraktur', 'bubble', 'square', 'tiny', 'inverted', 'wide', 'circled', 'fullwidth', 'leet', 'plain'];

function mathAlnum(upper, lower, digit) {
  return (ch) => {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) return String.fromCodePoint(upper + (c - 65));
    if (c >= 97 && c <= 122) return String.fromCodePoint(lower + (c - 97));
    if (digit && c >= 48 && c <= 57) return String.fromCodePoint(digit + (c - 48));
    return ch;
  };
}

function style(text, font) {
  const fn = FONTS[font] || FONTS.plain;
  return [...String(text || '')].map(fn).join('');
}

const FRAMES = {
  none: (t) => t,
  box: (t) => { const w = width(t) + 2; const b = '\u2500'.repeat(w); return `\u256d${b}\u256e\n\u2502 ${t} \u2502\n\u2570${b}\u256f`; },
  double: (t) => { const w = width(t) + 2; const b = '\u2550'.repeat(w); return `\u2554${b}\u2557\n\u2551 ${t} \u2551\n\u255a${b}\u255d`; },
  heavy: (t) => { const w = width(t) + 2; const b = '\u2501'.repeat(w); return `\u250f${b}\u2513\n\u2503 ${t} \u2503\n\u2517${b}\u251b`; },
  rounded: (t) => { const w = width(t) + 2; const b = '\u2500'.repeat(w); return `\u256d${b}\u256e\n\u2502 ${t} \u2502\n\u2570${b}\u256f`; },
  star: (t) => `\u2726 ${t} \u2726`,
  sparkle: (t) => `\u2727\u2726 \u2728 ${t} \u2728 \u2726\u2727`,
  brackets: (t) => `\u300c ${t} \u300d`,
  corners: (t) => `\u231c ${t} \u231d`,
  tech: (t) => `\u27e8 ${t} \u27e9`,
  dotted: (t) => `\u254c\u254c ${t} \u254c\u254c`,
  wave: (t) => `\u223f\u223f ${t} \u223f\u223f`,
  fire: (t) => `\ud83d\udd25 ${t} \ud83d\udd25`,
  pill: (t) => `\u2590 ${t} \u258c`,
  line: (t) => `\u2500\u2500 ${t} \u2500\u2500`,
};
const ALL_FRAMES = Object.keys(FRAMES);

const DIVIDERS = {
  none: '',
  line: '\u2500'.repeat(18),
  dots: '\u2022  \u2022  \u2022  \u2022  \u2022',
  stars: '\u2726 \u2726 \u2726 \u2726 \u2726',
  double: '\u2550'.repeat(18),
  wave: '\u3030\u3030\u3030\u3030\u3030\u3030\u3030\u3030',
};
const ALL_DIVIDERS = Object.keys(DIVIDERS);

const THEMES = {
  classic:   { pmEmoji: '\ud83d\udc1e', pmFont: 'smallcaps', pmFrame: 'none', pmBadge: 'card', pmTime: false, pmDate: false, pmTagline: 'Ladybug Mini \u00b7 Ntandomods', pmSignature: '', pmBold: false, pmUpper: false, pmDivider: 'none', pmVerify: false },
  premium:   { pmEmoji: '\ud83e\udeb6', pmFont: 'bold', pmFrame: 'star', pmBadge: 'card', pmTime: true, pmDate: false, pmTagline: 'Premium AI \u00b7 Verified', pmSignature: '\u2014 Sent by Ladybug Mini \u2726', pmBold: true, pmUpper: false, pmDivider: 'stars', pmVerify: true },
  luxury:    { pmEmoji: '\u2728', pmFont: 'script', pmFrame: 'double', pmBadge: 'card', pmTime: true, pmDate: true, pmTagline: 'Luxury Edition \u00b7 Concierge', pmSignature: '\u2014 Crafted with care \u2728', pmBold: true, pmUpper: false, pmDivider: 'double', pmVerify: true },
  neon:      { pmEmoji: '\u26a1', pmFont: 'bubble', pmFrame: 'tech', pmBadge: 'card', pmTime: true, pmDate: false, pmTagline: 'Neon AI \u00b7 Fast Lane', pmSignature: '\u2014 Powered by Micro \u26a1', pmBold: true, pmUpper: true, pmDivider: 'wave', pmVerify: true },
  minimal:   { pmEmoji: '', pmFont: 'plain', pmFrame: 'none', pmBadge: 'text', pmTime: false, pmDate: false, pmTagline: '', pmSignature: '', pmBold: false, pmUpper: false, pmDivider: 'none', pmVerify: false },
  verified:  { pmEmoji: '\u2714\ufe0f', pmFont: 'bold', pmFrame: 'brackets', pmBadge: 'card', pmTime: true, pmDate: false, pmTagline: 'Verified AI Assistant', pmSignature: '\u2014 Automated \u00b7 Transparent', pmBold: true, pmUpper: false, pmDivider: 'line', pmVerify: true },
  bank:      { pmEmoji: '', pmFont: 'plain', pmFrame: 'none', pmBadge: 'text', pmTime: true, pmDate: false, pmTagline: 'Automated assistant', pmSignature: '', pmBold: false, pmUpper: false, pmDivider: 'line', pmVerify: false },
};

const DEFAULTS = {
  pmEnabled: false, // simple by default: turn on with .micro mark on
  pmTheme: 'premium',
  pmTitle: '',
  pmTagline: 'Premium AI \u00b7 Verified',
  pmSignature: '\u2014 Sent by Ladybug Mini \u2726',
  pmEmoji: '\ud83e\udeb6',
  pmFont: 'bold',
  pmFrame: 'star',
  pmBadge: 'card',
  pmTime: true,
  pmDate: false,
  pmUpper: false,
  pmBold: true,
  pmDivider: 'stars',
  pmVerify: true,
  pmLink: '',
};

const NEVER = ['react', 'delete', 'poll', 'forward', 'pollUpdate', 'protocolMessage'];

/** Drop internal flags (__noSplit, __allowCard, any _-prefixed key) before the socket sees them. */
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
const MEDIA_KEYS = ['image', 'video', 'audio', 'document', 'sticker'];
const INTERACTIVE = ['buttons', 'templateButtons', 'interactiveButtons', 'sections', 'listMessage', 'interactiveMessage'];
const stripZW = (v) => String(v == null ? '' : v).replace(/[\u200b-\u200d\ufeff]/g, '');

function width(str) { return [...String(str || '')].reduce((n, ch) => n + (ch.codePointAt(0) > 0x2e7f ? 2 : 1), 0); }

function pad(n) { return String(n).padStart(2, '0'); }
function clockStr(d = new Date()) { return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function dateStr(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

function cfgOf(cfg) {
  const c = { ...DEFAULTS, ...(cfg || {}) };
  if (!FONTS[c.pmFont]) c.pmFont = 'bold';
  if (!FRAMES[c.pmFrame]) c.pmFrame = 'none';
  if (!DIVIDERS[c.pmDivider]) c.pmDivider = 'none';
  if (!['card', 'text'].includes(c.pmBadge)) c.pmBadge = 'card';
  if (!THEMES[c.pmTheme]) c.pmTheme = 'premium';
  return c;
}

/** Apply a named theme to a settings patch. */
function theme(name, extra = {}) {
  const key = String(name || '').toLowerCase();
  const t = THEMES[key] || THEMES.premium;
  return { pmEnabled: true, pmTheme: THEMES[key] ? key : 'premium', ...t, ...extra };
}

/**
 * Render the premium tag.
 * Returns { core, display, title, tagline, footer, signature, lines }
 */
function render(cfg = h.load(), date = new Date()) {
  const c = cfgOf(cfg);
  const raw = String(c.pmTitle || c.watermark || '').trim().slice(0, 60) || 'AI LADYBUG MINI';
  const text = c.pmUpper ? raw.toUpperCase() : raw;
  const styled = style(text, c.pmFont);
  const core = styled;
  const bits = [];
  if (c.pmEmoji) bits.push(c.pmEmoji);
  bits.push(styled);
  if (c.pmVerify) bits.push('\u2714\ufe0f');
  if (c.pmTime) bits.push(`\u00b7 ${clockStr(date)}`);
  if (c.pmDate) bits.push(`\u00b7 ${dateStr(date)}`);
  const plainLine = bits.join(' ');
  const line = c.pmBold ? `*${plainLine}*` : plainLine;
  const framed = FRAMES[c.pmFrame] ? FRAMES[c.pmFrame](line) : line;
  const display = framed;
  const tagline = String(c.pmTagline || '').trim();
  const signature = String(c.pmSignature || '').trim();
  const divider = DIVIDERS[c.pmDivider] || '';
  return { core, display, title: plainLine, tagline, signature, divider, styled, theme: c.pmTheme };
}

/** Wrap the tag in a text block with divider and signature, for text style. */
function textBlock(cfg, date) {
  const r = render(cfg, date);
  return r.display;
}

/** Remove a previously applied core watermark so the premium tag replaces it. */
function stripCore(body, cfg) {
  try {
    const m = h.renderMark(cfg || h.load());
    let out = String(body);
    for (const needle of [m.display, m.core].filter(Boolean)) {
      if (out.startsWith(needle)) out = out.slice(needle.length).replace(/^\s+/, '');
      if (out.endsWith(needle)) out = out.slice(0, -needle.length).replace(/\s+$/, '');
      if (out.startsWith(`> ${needle}`)) out = out.slice(needle.length + 2).replace(/^\s+/, '');
      if (out.endsWith(`> ${needle}`)) out = out.slice(0, -(needle.length + 2)).replace(/\s+$/, '');
    }
    return out;
  } catch (_) { return String(body); }
}

function apply(content, cfg = h.load()) {
  const c = cfgOf(cfg);
  if (!c.pmEnabled) return content;
  if (!content || typeof content !== 'object') return content;
  if (NEVER.some((k) => k in content)) return content;
  const r = render(cfg);
  const mark = r.display;
  if (!mark) return content;

  if (INTERACTIVE.some((k) => k in content)) {
    const f = String(content.footer || '');
    if (stripZW(f).includes(stripZW(r.core))) return content;
    return { ...content, footer: f ? `${f} \u00b7 ${mark}` : mark };
  }

  const hasText = typeof content.text === 'string' && content.text.trim();
  const hasMedia = MEDIA_KEYS.some((k) => k in content);
  if (!hasText && !hasMedia) return content;

  if ('edit' in content && hasText) {
    const body = stripCore(content.text, cfg);
    if (stripZW(body).includes(stripZW(r.core))) return content;
    return { ...content, text: `${body.trimEnd()}\n\n> ${mark}${r.signature ? `\n> ${r.signature}` : ''}` };
  }

  if (c.pmBadge === 'card') {
    const ci = content.contextInfo || {};
    const old = ci.externalAdReply;
    const titleCore = stripZW(r.core);
    if (old && stripZW(old.title).includes(titleCore)) return content;
    const subParts = [r.tagline];
    if (c.pmTime) subParts.push(clockStr());
    if (c.pmDate) subParts.push(dateStr());
    if (c.pmVerify) subParts.push('Verified');
    const body = subParts.filter(Boolean).join(' \u00b7 ').slice(0, 80);
    const card = {
      ...(old || {}),
      title: r.title.slice(0, 80),
      body,
      mediaType: 1,
      thumbnail: (old && old.thumbnail) || THUMB,
      showAdAttribution: false,
      renderLargerThumbnail: false,
    };
    const link = c.pmLink || c.link || '';
    if (/^https:\/\//i.test(link) && !/github/i.test(link)) { card.sourceUrl = link; card.mediaUrl = link; }
    const out = { ...content, contextInfo: { ...ci, externalAdReply: card }, __allowCard: true };
    if (r.signature && hasText && !stripZW(content.text).includes(stripZW(r.signature))) {
      const clean = stripCore(content.text, cfg);
      out.text = `${clean.trimEnd()}\n\n${r.divider ? r.divider + '\n' : ''}${r.signature}`;
    }
    return out;
  }

  // Text style: header block + optional signature footer.
  const key = hasText ? 'text' : (typeof content.caption === 'string' && content.caption.trim() ? 'caption' : null);
  const block = textBlock(cfg);
  if (!key) {
    if (['image', 'video', 'document'].some((k) => k in content)) return { ...content, caption: block };
    return content;
  }
  const body = stripCore(String(content[key]), cfg);
  if (stripZW(body).includes(stripZW(r.core))) return content;
  const sig = r.signature ? `\n\n${r.signature}` : '';
  const head = c.pmDivider !== 'none' && r.divider ? `${block}\n${r.divider}` : block;
  const next = body.includes(r.signature) ? `${head}\n\n${body}` : `${head}\n\n${body}${sig}`;
  return { ...content, [key]: next };
}

/** Wrap a socket so every outgoing message gets the premium watermark. */
const proxies = new WeakMap();
function wrap(sock) {
  if (!sock || typeof sock.sendMessage !== 'function' || sock.__pmWrapped) return sock;
  const existing = proxies.get(sock);
  if (existing) return existing;
  const orig = sock.sendMessage.bind(sock);
  const proxy = Object.create(sock);
  proxy.sendMessage = (jid, content, options) => {
    try {
      content = stripInternal(content);
      const cfg = h.load();
      if (cfg.pmEnabled && !(typeof jid === 'string' && (jid.includes('@broadcast') || jid.includes('@newsletter') || jid.includes('status.broadcast')))) {
        content = apply(content, cfg);
      }
    } catch (_) { /* watermark must never stop a send */ }
    return orig(jid, content, options);
  };
  Object.defineProperty(proxy, '__pmWrapped', { value: true, enumerable: false });
  proxies.set(sock, proxy);
  return proxy;
}

/** Patch a socket in place (used from index.js next to core markSocket). */
function markSocket(sock) {
  if (!sock || typeof sock.sendMessage !== 'function' || sock.__pmMarked) return sock;
  const orig = sock.sendMessage.bind(sock);
  sock.sendMessage = (jid, content, options) => {
    try {
      content = stripInternal(content);
      const cfg = h.load();
      if (cfg.pmEnabled && !(typeof jid === 'string' && (jid.includes('@broadcast') || jid.includes('@newsletter') || jid.includes('status.broadcast')))) {
        content = apply(content, cfg);
      }
    } catch (_) { /* optional */ }
    return orig(jid, content, options);
  };
  sock.__pmMarked = true;
  return sock;
}

module.exports = {
  DEFAULTS, THEMES, FONTS: ALL_FONTS, FRAMES: ALL_FRAMES, DIVIDERS: ALL_DIVIDERS,
  render, theme, apply, wrap, markSocket, cfgOf, style, stripInternal,
};
