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

const THUMB = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/7QBQUGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAABgcAm4AE01hZGUgd2l0aCBHb29nbGUgQUk4QklNBCUAAAAAABDIs4lltEU3qRin51mYyOP2/+EDAWh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC8APHg6eG1wbWV0YSB4bWxuczp4PSJhZG9iZTpuczptZXRhLyIgeDp4bXB0az0iQWRvYmUgWE1QIENvcmUgNy4wLWMwMDAiPgo8cmRmOlJERiB4bWxuczpyZGY9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkvMDIvMjItcmRmLXN5bnRheC1ucyMiIHhtbG5zOnhtcD0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wLyIgeG1sbnM6ZGM9Imh0dHA6Ly9wdXJsLm9yZy9kYy9lbGVtZW50cy8xLjEvIiB4bWxuczpleGlmPSJodHRwOi8vbnMuYWRvYmUuY29tL2V4aWYvMS4wLyIgeG1sbnM6eG1sPSJodHRwOi8vd3d3LnczLm9yZy9YTUwvMTk5OC9uYW1lc3BhY2UiIHhtbG5zOklwdGM0eG1wRXh0PSJodHRwOi8vaXB0Yy5vcmcvc3RkL0lwdGM0eG1wRXh0LzIwMDgtMDItMjkvIiB4bWxuczpwaG90b3Nob3A9Imh0dHA6Ly9ucy5hZG9iZS5jb20vcGhvdG9zaG9wLzEuMC8iPgogIDxyZGY6RGVzY3JpcHRpb24gcmRmOmFib3V0PSIiIElwdGM0eG1wRXh0OkRpZ2l0YWxTb3VyY2VGaWxlVHlwZT0iaHR0cDovL2N2LmlwdGMub3JnL25ld3Njb2Rlcy9kaWdpdGFsc291cmNldHlwZS90cmFpbmVkQWxnb3JpdGhtaWNNZWRpYSIgSXB0YzR4bXBFeHQ6RGlnaXRhbFNvdXJjZVR5cGU9Imh0dHA6Ly9jdi5pcHRjLm9yZy9uZXdzY29kZXMvZGlnaXRhbHNvdXJjZXR5cGUvdHJhaW5lZEFsZ29yaXRobWljTWVkaWEiIHBob3Rvc2hvcDpDcmVkaXQ9Ik1hZGUgd2l0aCBHb29nbGUgQUkiLz4KPC9yZGY6UkRGPgo8L3g6eG1wbWV0YT4K/9sAQwAJBgcIBwYJCAcICgoJCw0WDw0MDA0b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', 'base64');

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
  pmEnabled: false,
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
    const out = { ...content, contextInfo: { ...ci, externalAdReply: card } };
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
      if (h.isEnabled() && !(typeof jid === 'string' && (jid.includes('@broadcast') || jid.includes('@newsletter') || jid.includes('status.broadcast')))) {
        content = apply(content, h.load());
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
      if (h.isEnabled() && !(typeof jid === 'string' && (jid.includes('@broadcast') || jid.includes('@newsletter') || jid.includes('status.broadcast')))) {
        content = apply(content, h.load());
      }
    } catch (_) { /* optional */ }
    return orig(jid, content, options);
  };
  sock.__pmMarked = true;
  return sock;
}

module.exports = {
  DEFAULTS, THEMES, FONTS: ALL_FONTS, FRAMES: ALL_FRAMES, DIVIDERS: ALL_DIVIDERS,
  render, theme, apply, wrap, markSocket, cfgOf, style,
};
