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
 *
 * v2.3 additions (the "fit" release):
 *   pmFit (bool, default true)  measure everything and keep it on one line
 *   pmMaxWidth (number)         visual-column budget for the card title / text tag (default 34)
 *   pmRule (number)             longest ruler/box line allowed in any reply (default 18)
 *   pmThumb                     'ntandomods' | 'ladybug' | 'none'
 *   pmEvery (minutes)           tag a chat at most once per N minutes (0 = every reply)
 *   pmMinChars (number)         never tag replies shorter than this (0 = no minimum)
 *   pmChats                     'all' | 'private' | 'groups'
 *   pmTaglines (array)          rotate through several taglines instead of one fixed line
 */
const h = require('./humanize');

const THUMB_LADYBUG = Buffer.from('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', 'base64');
// Ntandomods mark on its brand-dark tile (192x192 JPEG, under 5 KB). Default card thumbnail.
const THUMB_NTANDOMODS = Buffer.from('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', 'base64');
const THUMBS = { ntandomods: THUMB_NTANDOMODS, ladybug: THUMB_LADYBUG };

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

// Multi-line frames have NO side walls: WhatsApp uses a proportional font, so a right-hand wall
// never lines up and wraps on narrow phones. Corners + a capped rule always look right.
function bars(t, cap, ch, l, r) {
  const b = ch.repeat(barLen(t, cap));
  return { top: `${l}${b}${r}`, bottom: `${l === '\u256d' ? '\u2570' : l === '\u2554' ? '\u255a' : '\u2517'}${b}${r === '\u256e' ? '\u256f' : r === '\u2557' ? '\u255d' : '\u251b'}` };
}
const FRAMES = {
  none: (t) => t,
  box: (t, cap) => { const b = bars(t, cap, '\u2500', '\u256d', '\u256e'); return `${b.top}\n${t}\n${b.bottom}`; },
  double: (t, cap) => { const b = bars(t, cap, '\u2550', '\u2554', '\u2557'); return `${b.top}\n${t}\n${b.bottom}`; },
  heavy: (t, cap) => { const b = bars(t, cap, '\u2501', '\u250f', '\u2513'); return `${b.top}\n${t}\n${b.bottom}`; },
  rounded: (t, cap) => { const b = bars(t, cap, '\u2500', '\u256d', '\u256e'); return `${b.top}\n${t}\n${b.bottom}`; },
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
// Extra width a frame adds around a one-line tag, measured (not guessed) so new frames just work.
function frameExtra(name) {
  const f = FRAMES[name];
  if (!f) return 0;
  const lines = f('\u00b7', 40).split('\n');
  return Math.max(0, width(lines.length === 3 ? lines[1] : lines[0]) - cw('\u00b7'));
}
const ALL_FRAMES = Object.keys(FRAMES);

const DIVIDERS = {
  none: '',
  line: '\u2500'.repeat(16),
  dots: '\u2022  \u2022  \u2022  \u2022  \u2022',
  stars: '\u2726 \u2726 \u2726 \u2726 \u2726',
  double: '\u2550'.repeat(16),
  wave: '\u223f'.repeat(10),
};
const ALL_DIVIDERS = Object.keys(DIVIDERS);

const THEMES = {
  classic:   { pmEmoji: '\ud83d\udc1e', pmFont: 'smallcaps', pmFrame: 'none', pmBadge: 'card', pmTime: false, pmDate: false, pmTagline: 'Ladybug Mini \u00b7 Ntandomods', pmSignature: '', pmBold: false, pmUpper: false, pmDivider: 'none', pmVerify: false },
  premium:   { pmEmoji: '\ud83e\udeb6', pmFont: 'bold', pmFrame: 'star', pmBadge: 'card', pmTime: true, pmDate: false, pmTagline: 'Premium AI \u00b7 Verified', pmSignature: '\u2014 Sent by Ladybug Mini \u2726', pmBold: true, pmUpper: false, pmDivider: 'stars', pmVerify: true },
  ladybug:   { pmEmoji: '', pmFont: 'plain', pmFrame: 'none', pmBadge: 'none', pmTime: false, pmDate: false, pmTagline: '', pmSignature: '', pmBold: false, pmUpper: false, pmDivider: 'none', pmVerify: false, pmTick: true },
  luxury:    { pmEmoji: '\u2728', pmFont: 'script', pmFrame: 'double', pmBadge: 'card', pmTime: true, pmDate: true, pmTagline: 'Luxury Edition \u00b7 Concierge', pmSignature: '', pmBold: true, pmUpper: false, pmDivider: 'double', pmVerify: true },
  neon:      { pmEmoji: '\u26a1', pmFont: 'bubble', pmFrame: 'tech', pmBadge: 'card', pmTime: true, pmDate: false, pmTagline: 'Neon AI \u00b7 Fast Lane', pmSignature: '\u2014 Powered by Micro \u26a1', pmBold: true, pmUpper: true, pmDivider: 'wave', pmVerify: true },
  minimal:   { pmEmoji: '', pmFont: 'plain', pmFrame: 'none', pmBadge: 'text', pmTime: false, pmDate: false, pmTagline: '', pmSignature: '', pmBold: false, pmUpper: false, pmDivider: 'none', pmVerify: false },
  verified:  { pmEmoji: '\u2714\ufe0f', pmFont: 'bold', pmFrame: 'brackets', pmBadge: 'card', pmTime: true, pmDate: false, pmTagline: 'Verified AI Assistant', pmSignature: '\u2014 Automated \u00b7 Transparent', pmBold: true, pmUpper: false, pmDivider: 'line', pmVerify: true },
  ntandomods: { pmEmoji: '\ud83e\udde1', pmFont: 'bold', pmFrame: 'line', pmBadge: 'card', pmTime: true, pmDate: false, pmTagline: 'Systems, made with love', pmSignature: '', pmBold: true, pmUpper: false, pmDivider: 'none', pmVerify: false, pmThumb: 'ntandomods' },
  compact:   { pmEmoji: '\ud83e\udeb6', pmFont: 'smallcaps', pmFrame: 'none', pmBadge: 'card', pmTime: false, pmDate: false, pmTagline: 'Ntandomods', pmSignature: '', pmBold: false, pmUpper: false, pmDivider: 'none', pmVerify: false, pmMaxWidth: 26 },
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
  pmFit: true,
  pmMaxWidth: 34,
  pmRule: 18,
  pmThumb: 'ntandomods',
  pmEvery: 0,
  pmMinChars: 0,
  pmChats: 'all',
  pmTaglines: [],
  pmTick: true,            // tiny Meta-AI-style mark on the last line, so it sits beside WhatsApp's own clock
  pmTickTime: false,       // bot-drawn clock just before the mark: "12:00 ✦ ᴀɪ"
  pmTickText: '\u2726 \u029f\u1d00\u1d05\u028f\u0299\u1d1c\u0262', // ✦ ʟᴀᴅʏʙᴜɢ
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

/**
 * Visual width in "columns" of an average Latin letter in WhatsApp's proportional font.
 * Emoji and CJK are 2, math-alphanumeric fonts about 1.25, capitals 1.15, narrow glyphs half.
 * It is an estimate, tuned so a title that measures <= 34 fits one line of a link card
 * on a 360dp phone, but it is stable and testable, which is what matters.
 */
function cw(ch) {
  const c = ch.codePointAt(0);
  if (c === 0x200b || c === 0x200c || c === 0x200d || c === 0xfeff || c === 0xfe0f || c === 0xfe0e || (c >= 0x300 && c <= 0x36f)) return 0;
  if (c >= 0x1f000 || (c >= 0x2600 && c <= 0x27bf && c !== 0x2726 && c !== 0x2727 && c !== 0x2736)) return 2;
  if (c === 0x2a) return 0; // '*' is a bold marker, not drawn
  if (c >= 0x2e80 && c <= 0xffef) return 2;
  if (c >= 0x1d400 && c <= 0x1d7ff) return 1.25;
  if (c >= 0x2500 && c <= 0x259f) return 1;
  if (c >= 65 && c <= 90) return 1.15;
  if ('il.,:;\'|!`'.includes(ch)) return 0.5;
  if (ch === ' ' || ch === '\u00a0') return 0.6;
  return 1;
}
function width(str) { return Math.round([...String(str || '')].reduce((n, ch) => n + cw(ch), 0) * 100) / 100; }

/** Cut text to `max` columns on a word boundary, adding an ellipsis only when something was cut. */
function truncate(str, max) {
  const chars = [...String(str || '')];
  if (width(str) <= max) return String(str || '');
  let out = '';
  let w = 0;
  for (const ch of chars) {
    const n = cw(ch);
    if (w + n > max - 1) break;
    out += ch; w += n;
  }
  const cut = out.replace(/\s+\S*$/, '');
  return `${(cut.length >= out.length * 0.6 ? cut : out).replace(/[\s\u00b7,;:|\-]+$/, '')}\u2026`;
}

const RULE_CHARS = '\u2550\u2500\u2501\u25ac\u25ad\u25b0\u25b1\u254c\u2504\u2508\u2574\u2576';
const RULE_RUN = new RegExp(`([${RULE_CHARS}])\\1{3,}`, 'g');
const WEAK_RULE = /^([\s>]*)([-=_~*\u2022\u00b7\u2014\u2013]{2,})\s*$/;

/**
 * Keep a reply's decoration inside the screen. Long runs of box-drawing characters wrap on a
 * phone and turn a tidy menu into a staircase, so every run is clamped to `maxRule`
 * columns. Text inside ``` fences, URLs and normal prose are never touched.
 */
function autofit(text, maxRule = 18) {
  if (typeof text !== 'string' || !text) return text;
  const max = Math.max(4, Math.min(60, Math.floor(Number(maxRule)) || 18));
  let fenced = false;
  const lines = text.split('\n').map((line) => {
    if (/^\s*```/.test(line)) { fenced = !fenced; return line; }
    if (fenced) return line;
    let out = line.replace(RULE_RUN, (m, ch) => (m.length > max ? ch.repeat(max) : m));
    const weak = WEAK_RULE.exec(out);
    if (weak && weak[2].length > max + 6) out = `${weak[1]}${weak[2].slice(0, max)}`;
    return out;
  });
  return lines.join('\n').replace(/\n{4,}/g, '\n\n\n');
}

function barLen(t, cap) { return Math.max(8, Math.min(cap || 18, Math.round(width(t)))); }

function pad(n) { return String(n).padStart(2, '0'); }
function clockStr(d = new Date()) { return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function dateStr(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

function num(v, min, max, dflt) { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; }

function cfgOf(cfg) {
  const c = { ...DEFAULTS, ...(cfg || {}) };
  if (!FONTS[c.pmFont]) c.pmFont = 'bold';
  if (!FRAMES[c.pmFrame]) c.pmFrame = 'none';
  if (!DIVIDERS[c.pmDivider]) c.pmDivider = 'none';
  if (!['card', 'text', 'none'].includes(c.pmBadge)) c.pmBadge = 'card';
  if (!THEMES[c.pmTheme]) c.pmTheme = 'premium';
  c.pmFit = c.pmFit !== false;
  c.pmMaxWidth = num(c.pmMaxWidth, 16, 60, 34);
  c.pmRule = num(c.pmRule, 4, 40, 18);
  c.pmEvery = num(c.pmEvery, 0, 1440, 0);
  c.pmMinChars = num(c.pmMinChars, 0, 500, 0);
  if (!['ntandomods', 'ladybug', 'none'].includes(c.pmThumb)) c.pmThumb = 'ntandomods';
  if (!['all', 'private', 'groups'].includes(c.pmChats)) c.pmChats = 'all';
  c.pmTick = c.pmTick !== false;
  c.pmTickTime = c.pmTickTime === true;
  c.pmTickText = String(c.pmTickText || DEFAULTS.pmTickText).replace(/[\r\n]+/g, ' ').trim().slice(0, 16) || DEFAULTS.pmTickText;
  c.pmTaglines = Array.isArray(c.pmTaglines) ? c.pmTaglines.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 8) : [];
  return c;
}

/** Apply a named theme to a settings patch. */
function theme(name, extra = {}) {
  const key = String(name || '').toLowerCase();
  const t = THEMES[key] || THEMES.premium;
  // a theme is a complete look: width/thumb overrides from a previous theme must not leak in
  return { pmEnabled: true, pmTheme: THEMES[key] ? key : 'premium', pmMaxWidth: DEFAULTS.pmMaxWidth, pmThumb: DEFAULTS.pmThumb, ...t, ...extra };
}

let taglineTurn = 0;
function pickTagline(c) {
  if (c.pmTaglines.length) return c.pmTaglines[taglineTurn++ % c.pmTaglines.length];
  return String(c.pmTagline || '').trim();
}

/**
 * Render the premium tag, fitted to the screen.
 * Optional features are dropped in a fixed order when the line is too wide (date, verified tick,
 * clock, then the title itself is shortened with an ellipsis), so it never wraps or loses its meaning.
 * Returns { core, display, title, tagline, footer, signature, lines, width, trimmed }
 */
function render(cfg = h.load(), date = new Date()) {
  const c = cfgOf(cfg);
  const raw = String(c.pmTitle || c.watermark || '').trim().slice(0, 60) || 'AI LADYBUG MINI';
  const text = c.pmUpper ? raw.toUpperCase() : raw;
  const fit = c.pmFit;
  const budget = c.pmMaxWidth - (fit ? frameExtra(c.pmFrame) : 0);
  const parts = { emoji: !!c.pmEmoji, verify: !!c.pmVerify, time: !!c.pmTime, date: !!c.pmDate };
  const build = (p, title) => {
    const bits = [];
    if (p.emoji) bits.push(c.pmEmoji);
    bits.push(title);
    if (p.verify) bits.push('\u2714\ufe0f');
    if (p.time) bits.push(`\u00b7 ${clockStr(date)}`);
    if (p.date) bits.push(`\u00b7 ${dateStr(date)}`);
    return bits.join(' ');
  };
  let styled = style(text, c.pmFont);
  let plainLine = build(parts, styled);
  let trimmed = false;
  if (fit) {
    for (const drop of ['date', 'verify', 'time']) {
      if (width(plainLine) <= budget) break;
      parts[drop] = false; trimmed = true;
      plainLine = build(parts, styled);
    }
    if (width(plainLine) > budget) {
      const extra = width(build(parts, ''));
      let room = Math.max(6, budget - extra);
      // styled glyphs are wider than their source letters: shorten the SOURCE text, then style it
      let src = text;
      while (src.length > 1 && width(style(src, c.pmFont)) > room) src = src.slice(0, -1);
      src = src.replace(/\s+\S*$/, (m) => (src.length > 8 ? '' : m)).trimEnd();
      styled = style(src, c.pmFont) + (src.length < text.length ? '\u2026' : '');
      plainLine = build(parts, styled);
      trimmed = true;
    }
  }
  const core = styled;
  const line = c.pmBold ? `*${plainLine}*` : plainLine;
  const framed = FRAMES[c.pmFrame] ? FRAMES[c.pmFrame](line, fit ? c.pmRule : 40) : line;
  const display = framed;
  const tagline = pickTagline(c);
  const signature = String(c.pmSignature || '').trim();
  const divider = DIVIDERS[c.pmDivider] || '';
  return { core, display, title: plainLine, tagline, signature, divider, styled, theme: c.pmTheme, width: width(plainLine), trimmed };
}

/**
 * The link-card subtitle. One line, <= 30 columns (a phone cuts it at about 32). The clock is
 * NOT repeated here when the title already shows it, and "Verified" is never printed twice.
 */
function cardBody(r, c, date = new Date()) {
  const fit = c.pmFit;
  const limit = fit ? Math.min(30, c.pmMaxWidth) : 80;
  const hasTime = /\d\d:\d\d/.test(r.title);
  const hasDate = /\d{4}-\d\d-\d\d/.test(r.title);
  const bits = [r.tagline];
  const add = (txt) => { if (txt && !bits.join(' ').toLowerCase().includes(txt.toLowerCase())) bits.push(txt); };
  const fits = (txt) => !fit || width([...bits, txt].filter(Boolean).join(' \u00b7 ')) <= limit;
  if (c.pmVerify && fits('Verified')) add('Verified');
  if (c.pmTime && !hasTime && fits(clockStr(date))) add(clockStr(date));
  if (c.pmDate && !hasDate && fits(dateStr(date))) add(dateStr(date));
  const body = bits.filter(Boolean).join(' \u00b7 ');
  return fit ? truncate(body, limit) : body.slice(0, 80);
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

/** Last time each chat was tagged (for pmEvery). Memory only, never persisted. */
const lastTagged = new Map();
const MAX_TRACKED = 2000;

function isGroup(jid) { return typeof jid === 'string' && jid.endsWith('@g.us'); }

/** The visible text of a payload, for length checks. */
function bodyOf(content) {
  if (!content || typeof content !== 'object') return '';
  if (typeof content.text === 'string') return content.text;
  if (typeof content.caption === 'string') return content.caption;
  return '';
}

/**
 * Should this reply carry the tag at all? Decides on chat type, minimum length and the per-chat
 * cooldown. `commit` records the send so the next reply to the same chat can be skipped.
 */
function shouldTag(content, c, jid, now = Date.now(), commit = false) {
  if (jid) {
    if (c.pmChats === 'private' && isGroup(jid)) return false;
    if (c.pmChats === 'groups' && !isGroup(jid)) return false;
  }
  if (c.pmMinChars && stripZW(bodyOf(content)).trim().length < c.pmMinChars && !MEDIA_KEYS.some((k) => k in (content || {}))) return false;
  if (c.pmEvery && jid) {
    const last = lastTagged.get(jid) || 0;
    if (now - last < c.pmEvery * 60000) return false;
    if (commit) {
      lastTagged.set(jid, now);
      if (lastTagged.size > MAX_TRACKED) lastTagged.delete(lastTagged.keys().next().value);
    }
  }
  return true;
}

/**
 * Fit-only pass: clamp rulers and long box lines in the text, caption and footer, whatever the
 * watermark settings are. It never adds anything and is safe to run twice.
 */
function fitContent(content, cfg = h.load()) {
  const c = cfgOf(cfg);
  if (!c.pmFit || !content || typeof content !== 'object' || Buffer.isBuffer(content)) return content;
  if (NEVER.some((k) => k in content)) return content;
  let out = content;
  for (const k of ['text', 'caption', 'footer']) {
    if (typeof content[k] !== 'string') continue;
    const fixed = autofit(content[k], c.pmRule);
    if (fixed !== content[k]) out = out === content ? { ...content, [k]: fixed } : { ...out, [k]: fixed };
  }
  return out;
}

function applyMain(content, cfg = h.load(), jid) {
  const c = cfgOf(cfg);
  if (!content || typeof content !== 'object') return content;
  content = fitContent(content, cfg);
  if (!c.pmEnabled) return content;
  if (NEVER.some((k) => k in content)) return content;
  const r = render(cfg);
  const mark = r.display;
  if (!mark) return content;
  if (!shouldTag(content, c, jid, Date.now(), true)) return content;

  if (c.pmBadge === 'none') {
    // Bottom-mark-only style: nothing on top. Remove any older header/core mark, the micro mark is added by withTick.
    if (INTERACTIVE.some((k) => k in content)) return content;
    const out = { ...content };
    for (const k of ['text', 'caption']) if (typeof out[k] === 'string') out[k] = stripCore(out[k], cfg);
    if (out.contextInfo && out.contextInfo.externalAdReply && !('__keepCard' in out)) {
      const { externalAdReply, ...rest } = out.contextInfo; // eslint-disable-line no-unused-vars
      out.contextInfo = rest;
    }
    return out;
  }

  if (INTERACTIVE.some((k) => k in content)) {
    const f = String(content.footer || '');
    if (stripZW(f).includes(stripZW(r.core))) return content;
    const oneLine = c.pmFit ? mark.replace(/\n/g, ' ') : mark; // a footer is one line, always
    const foot = f ? `${f} \u00b7 ${oneLine}` : oneLine;
    return { ...content, footer: c.pmFit ? truncate(foot, 60) : foot };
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
    const body = cardBody(r, c);
    const thumb = c.pmThumb === 'none' ? undefined : (THUMBS[c.pmThumb] || THUMB_NTANDOMODS);
    const card = {
      ...(old || {}),
      title: c.pmFit ? truncate(r.title, Math.max(c.pmMaxWidth, 20)) : r.title.slice(0, 80),
      body,
      mediaType: 1,
      showAdAttribution: false,
      renderLargerThumbnail: false,
    };
    const keep = old && old.thumbnail;
    if (keep || thumb) card.thumbnail = keep || thumb;
    const link = c.pmLink || c.link || '';
    if (/^https:\/\//i.test(link) && !/github/i.test(link)) { card.sourceUrl = link; card.mediaUrl = link; }
    const out = { ...content, contextInfo: { ...ci, externalAdReply: card }, __allowCard: true };
    if (r.signature && hasText && !stripZW(content.text).includes(stripZW(r.signature))) {
      const clean = stripCore(content.text, cfg);
      const sig = c.pmFit ? truncate(r.signature, c.pmMaxWidth) : r.signature;
      out.text = `${clean.trimEnd()}\n\n${r.divider ? r.divider + '\n' : ''}${sig}`;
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
  const sig = r.signature ? `\n\n${c.pmFit ? truncate(r.signature, c.pmMaxWidth) : r.signature}` : '';
  const head = c.pmDivider !== 'none' && r.divider ? `${block}\n${r.divider}` : block;
  const next = body.includes(r.signature) ? `${head}\n\n${body}` : `${head}\n\n${body}${sig}`;
  return { ...content, [key]: next };
}

/**
 * Meta-AI-style micro mark. WhatsApp draws the clock itself, so the only way to sit "beside" it is to end
 * the message on a short last line: WhatsApp then puts its time on that same line. The mark is tiny
 * (small caps) and is added only to messages the premium layer actually tagged.
 */
const TICK_CLOCK_COLS = 9; // columns WhatsApp's own time + ticks occupy at the right edge
function withTick(tagged, before, c) {
  if (!c.pmTick || !c.pmEnabled || tagged === before) return tagged;
  if (!tagged || typeof tagged !== 'object' || Buffer.isBuffer(tagged)) return tagged;
  if (NEVER.some((k) => k in tagged) || INTERACTIVE.some((k) => k in tagged) || 'edit' in tagged) return tagged;
  const key = typeof tagged.text === 'string' && tagged.text.trim() ? 'text'
    : (typeof tagged.caption === 'string' && tagged.caption.trim() ? 'caption' : null);
  if (!key) return tagged;
  const mark = c.pmTickText;
  const tick = c.pmTickTime ? `${clockStr()} ${mark}` : mark; // time first, then the watermark
  const cur = tagged[key];
  const lines = cur.trimEnd().split('\n');
  if (stripZW(lines[lines.length - 1]).replace(/\u00a0/g, '').trim().endsWith(stripZW(mark))) return tagged; // already there
  // Right-align: pad the last line with non-breaking spaces so the mark ends just before WhatsApp's clock.
  // The bubble is as wide as its longest line (capped), and the clock ("12:00 pm" + ticks) needs ~9 columns.
  const longest = Math.max(...lines.map((l) => width(l)), 0);
  const target = Math.min(Math.max(longest, 14), c.pmMaxWidth);
  const padCols = target - TICK_CLOCK_COLS - width(tick);
  const pad = padCols > 0 ? '\u00a0'.repeat(Math.round(padCols / cw(' '))) : '';
  return { ...tagged, [key]: `${cur.trimEnd()}\n${pad}${tick}` };
}

function apply(content, cfg = h.load(), jid) {
  const c = cfgOf(cfg);
  const before = fitContent(content, cfg);
  const out = applyMain(before, cfg, jid); // 'before' is already fitted, so an untagged message comes back as the same object
  return withTick(out, before, c);
}

const SKIP_JID = (jid) => typeof jid === 'string' && (jid.includes('@broadcast') || jid.includes('@newsletter') || jid.includes('status.broadcast'));

/** One send path for wrap() and markSocket(): never lets the watermark stop a send. */
function prepare(jid, content) {
  try {
    content = stripInternal(content);
    if (SKIP_JID(jid)) return content;
    const cfg = h.load();
    content = apply(content, cfg, jid);
  } catch (_) { /* watermark must never stop a send */ }
  return content;
}

/** Wrap a socket so every outgoing message gets the premium watermark (and is fitted to the screen). */
const proxies = new WeakMap();
function wrap(sock) {
  if (!sock || typeof sock.sendMessage !== 'function' || sock.__pmWrapped) return sock;
  const existing = proxies.get(sock);
  if (existing) return existing;
  const orig = sock.sendMessage.bind(sock);
  const proxy = Object.create(sock);
  proxy.sendMessage = (jid, content, options) => orig(jid, prepare(jid, content), options);
  try { require('./report').install(proxy); } catch (_) { /* optional daily report */ }
  Object.defineProperty(proxy, '__pmWrapped', { value: true, enumerable: false });
  proxies.set(sock, proxy);
  return proxy;
}

/** Patch a socket in place (used from index.js next to core markSocket). */
function markSocket(sock) {
  if (!sock || typeof sock.sendMessage !== 'function' || sock.__pmMarked) return sock;
  const orig = sock.sendMessage.bind(sock);
  sock.sendMessage = (jid, content, options) => orig(jid, prepare(jid, content), options);
  sock.__pmMarked = true;
  try { require('./report').install(sock); } catch (_) { /* optional daily report */ }
  return sock;
}

/**
 * Lint the current settings: what the tag measures, what was dropped to make it fit, and any
 * setting that is likely to wrap or get cut on a phone. Used by `.micro mark lint` and /api/fit.
 */
function lint(cfg = h.load()) {
  const c = cfgOf(cfg);
  const r = render(cfg);
  const body = cardBody(r, c);
  const warnings = [];
  if (!c.pmFit) warnings.push('Fit is off: long lines can wrap on small phones. Turn it on with: .micro mark fit on');
  if (r.trimmed) warnings.push('The title was too wide, so the date, tick, clock or part of the name was dropped to fit.');
  if (['fullwidth', 'wide', 'bubble', 'square'].includes(c.pmFont)) warnings.push(`The "${c.pmFont}" font is very wide; "bold" or "smallcaps" fit better.`);
  if (c.pmBadge === 'card' && width(c.pmTagline) > 30 && !c.pmTaglines.length) warnings.push('The tagline is longer than 30 columns and will end in an ellipsis on the card.');
  if (c.pmSignature && width(c.pmSignature) > c.pmMaxWidth) warnings.push('The signature is wider than the limit and will be shortened.');
  return {
    fit: c.pmFit, maxWidth: c.pmMaxWidth, titleWidth: r.width, titleOk: r.width <= c.pmMaxWidth,
    title: r.title, cardBody: body, cardBodyWidth: width(body), signatureWidth: width(r.signature),
    rule: c.pmRule, thumb: c.pmThumb, every: c.pmEvery, minChars: c.pmMinChars, chats: c.pmChats, warnings,
  };
}

module.exports = {
  DEFAULTS, THEMES, FONTS: ALL_FONTS, FRAMES: ALL_FRAMES, DIVIDERS: ALL_DIVIDERS,
  render, theme, apply, withTick, wrap, markSocket, cfgOf, style, stripInternal,
  // v2.3 fit + advanced
  width, truncate, autofit, fitContent, cardBody, shouldTag, lint, THUMBS,
  _resetTags: () => lastTagged.clear(),
};
