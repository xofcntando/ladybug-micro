/**
 * Ladybug Micro Premium Menu (v2.4)
 *
 * Builds a WhatsApp menu from the bot's REAL command list, styled by the Micro watermark theme
 * and kept inside the screen by the fit engine. Pure functions, zero dependencies; the bot
 * command (bot/micromenu.js) and the website demo (/api/menu) share this one file.
 *
 *   overview            categories with counts
 *   category            "fun", "adm" (prefixes work), "textmaker" ...
 *   search <word>       by name, alias or description
 *   (no argument)/all   ONE message with every command and its full description, nothing cut
 *   categories          just the category list
 *
 * Layout rules: one column, no side walls, rulers capped by the fit engine, every line measured
 * with the same widths as the watermark, so nothing wraps into a staircase on a phone.
 */
const fs = require('fs');
const path = require('path');
let pm = null;
try { pm = require('./premiummark'); } catch (_) { try { pm = require('./premiummark.js'); } catch (e) { pm = null; } }

const ORDER = ['general', 'ai', 'media', 'fun', 'games', 'utility', 'economy', 'info', 'textmaker', 'anime', 'premium', 'admin', 'owner', 'ladybug', 'prank', 'festive'];
const EMOJI = {
  general: '🏠', ai: '🤖', media: '🎬', fun: '🎭', games: '🎮', utility: '🧰', economy: '💰', download: '⬇️', crush: '💘', group: '🔵', info: 'ℹ️', textmaker: '🖋️',
  anime: '🌸', premium: '💎', admin: '🛡️', owner: '👑', ladybug: '🐞', prank: '😈', festive: '🎄',
};
const RESTRICTED = new Set(['owner']);
const SAFE_FONTS = ['bold', 'smallcaps', 'serif', 'mono', 'script', 'plain'];
const PAGE_CHARS = 3000;
// WhatsApp accepts ~65k characters in one text message. The default menu is ONE message; it only
// splits into pages if it would not fit under this, so users are never spammed with 3-6 messages.
const SINGLE_MAX = 50000;
const DESC_MAX = 200;

/** Clean a description read from source: undo \' \" \n escapes, collapse spaces, cut only at a word boundary. */
function cleanDesc(v) {
  let t = String(v || '').replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(['"`])/g, '$1').replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length > DESC_MAX) { t = t.slice(0, DESC_MAX).replace(/\s+\S*$/, '').replace(/[,;:\-\s]+$/, '') + '\u2026'; }
  return t;
}

const width = (s) => (pm ? pm.width(s) : [...String(s)].length);
const trunc = (s, n) => (pm ? pm.truncate(s, n) : (String(s).length > n ? String(s).slice(0, n - 1) + '\u2026' : String(s)));
const pad2 = (n) => String(n).padStart(2, '0');

/** Read the bot's commands/ folder (name, aliases, category, description, ownerOnly). */
function parseDir(root) {
  const out = [];
  if (!root || !fs.existsSync(root)) return out;
  for (const cat of fs.readdirSync(root).sort()) {
    const dir = path.join(root, cat);
    let st; try { st = fs.statSync(dir); } catch (_) { continue; }
    if (!st.isDirectory()) continue;
    for (const file of fs.readdirSync(dir).sort()) {
      if (!file.endsWith('.js')) continue;
      let src; try { src = fs.readFileSync(path.join(dir, file), 'utf8'); } catch (_) { continue; }
      const m = src.match(/\bname\s*:\s*['"]([^'"]+)['"]/);
      if (!m) continue;
      const grab = (key) => { const mm = src.match(new RegExp('\\b' + key + '\\s*:\\s*([\'"`])((?:\\\\.|(?!\\1).)*)\\1', 's')); return mm ? mm[2].trim() : ''; };
      const am = src.match(/\baliases\s*:\s*\[([^\]]*)\]/s);
      const own = src.match(/\bownerOnly\s*:\s*(true|false)/);
      out.push({
        name: m[1],
        aliases: am ? [...am[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]) : [],
        category: (grab('category') || cat).toLowerCase(),
        description: cleanDesc(grab('description')),
        ownerOnly: !!(own && own[1] === 'true') || RESTRICTED.has(cat),
      });
    }
  }
  return dedupe(out);
}

/** Normalise any list (the website's commands.json, or a registry) into menu entries. */
function fromList(list) {
  return dedupe((Array.isArray(list) ? list : []).filter((c) => c && c.name).map((c) => ({
    name: String(c.name),
    aliases: Array.isArray(c.aliases) ? c.aliases.map(String) : [],
    category: String(c.category || 'general').toLowerCase(),
    description: cleanDesc(c.description),
    ownerOnly: !!c.ownerOnly || RESTRICTED.has(String(c.category || '').toLowerCase()),
  })));
}

function dedupe(list) {
  const seen = new Map();
  for (const c of list) if (!seen.has(c.name)) seen.set(c.name, c);
  return [...seen.values()];
}

function categoriesOf(cmds) {
  const map = new Map();
  for (const c of cmds) { if (!map.has(c.category)) map.set(c.category, []); map.get(c.category).push(c); }
  const keys = [...map.keys()].sort((a, b) => {
    const ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  return keys.map((k) => ({ key: k, emoji: EMOJI[k] || '📁', commands: map.get(k).sort((a, b) => a.name.localeCompare(b.name)) }));
}

function fontOf(cfg) {
  const f = cfg && cfg.pmFont;
  return SAFE_FONTS.includes(f) ? f : 'bold';
}
const label = (txt, cfg) => (pm ? pm.style(txt, fontOf(cfg)) : txt);

// New design (v3): open-ended blocks. A heavy corner opens a section, a heavy rule closes it, and
// there are NO side walls, so a wrapped line can never turn into a staircase on a small phone.
const RULE = (cfg) => '\u2501'.repeat(Math.min(12, (cfg && cfg.pmRule) || 12));
const open = (title) => `\u250f\u2501 ${title}`;
const close = (cfg) => `\u2517${RULE(cfg)}`;
const num = (n) => '`' + pad2(n) + '`';

/** The header block: the Micro watermark title in its frame, without the clock. */
function header(cfg, now) {
  let title = 'LADYBUG MINI';
  let block = '';
  if (pm) {
    const c = { ...pm.cfgOf(cfg), pmTime: false, pmDate: false, pmVerify: true };
    const r = pm.render({ ...c, pmEnabled: true }, now);
    block = r.display;
    title = r.title;
  }
  return { block: block || `*${title}*`, title };
}

function greeting(user, now) {
  const hr = now.getHours();
  const part = hr < 5 ? 'Late night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  return `${part}${user ? `, *${String(user).replace(/[*_~`]/g, '').slice(0, 20)}*` : ''} \u00b7 ${pad2(hr)}:${pad2(now.getMinutes())}`;
}

/** Pick a category by exact name, then unique prefix, then a substring. */
function findCategory(cats, q) {
  const s = String(q || '').toLowerCase().trim();
  if (!s) return null;
  if (/^\d{1,2}$/.test(s)) return cats[Number(s) - 1] || null;
  return cats.find((c) => c.key === s) || cats.find((c) => c.key.startsWith(s)) || cats.find((c) => c.key.includes(s)) || null;
}

function search(cmds, q) {
  const s = String(q || '').toLowerCase().trim().replace(/^[.!/#]/, '');
  if (!s) return [];
  const scored = [];
  for (const c of cmds) {
    let score = 0;
    const names = [c.name, ...c.aliases].map((x) => x.toLowerCase());
    if (names.includes(s)) score = 100;
    else if (names.some((n) => n.startsWith(s))) score = 70;
    else if (names.some((n) => n.includes(s))) score = 50;
    else if (c.description.toLowerCase().includes(s)) score = 20;
    if (score) scored.push({ c, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name)).map((x) => x.c);
}

function row(cmd, prefix, limit, full) {
  const alias = cmd.aliases && cmd.aliases.length ? ` \u00b7 _${cmd.aliases.slice(0, 2).map((a) => prefix + a).join(', ')}_` : '';
  const head = `\u203a *${prefix}${cmd.name}*`;
  if (full) return cmd.description ? `${head}${alias}\n   ${cmd.description}` : `${head}${alias}`;
  const left = Math.max(0, limit - width(head) - 3);
  if (!cmd.description || left < 8) return head;
  return `${head} \u00b7 ${trunc(cmd.description, left)}`;
}

/** Split lines into pages that each stay under PAGE_CHARS, never cutting a line. */
function paginate(lines, intro, footer, pageChars) {
  const PAGE = pageChars || PAGE_CHARS;
  const pages = [];
  let cur = [];
  let len = intro.join('\n').length;
  for (const l of lines) {
    if (len + l.length + 1 > PAGE - footer.join('\n').length && cur.length) { pages.push(cur); cur = []; len = intro.join('\n').length; }
    cur.push(l); len += l.length + 1;
  }
  if (cur.length || !pages.length) pages.push(cur);
  return pages;
}

/**
 * Build a menu.
 * opts: { commands, query, user, isOwner, prefix, cfg, now, command }
 * Returns { kind, pages: [string], count }.
 */
function build(opts = {}) {
  const prefix = opts.prefix || '.';
  const cfg = opts.cfg || {};
  const now = opts.now || new Date();
  const limit = Math.min(36, Math.max(24, Number(cfg.pmMaxWidth) || 34));
  const mc = String(opts.command || 'menu');
  const visible = (opts.commands || []).filter((c) => opts.isOwner || !c.ownerOnly);
  const cats = categoriesOf(visible);
  const end = close(cfg);
  const head = header(cfg, now);
  const query = String(opts.query || '').trim();
  const word = query.toLowerCase().split(/\s+/)[0];
  const stat = `\ud83d\udce6 ${visible.length} commands  \u00b7  \ud83d\udd11 prefix *${prefix}*`;
  const intro = [head.block, '', greeting(opts.user, now), stat];
  const title = (c) => `${c.emoji} *${label(c.key.toUpperCase(), cfg)}* \u00b7 ${c.commands.length}`;

  // ---- search
  if (word === 'search' || word === 's' || word === 'find') {
    const q = query.split(/\s+/).slice(1).join(' ');
    const hits = search(visible, q).slice(0, 25);
    const body = hits.length ? hits.map((c) => row(c, prefix, limit, true)) : [`No command matches *${String(q).slice(0, 30) || '...'}*.`, `Try \`${prefix}${mc}\` for all categories.`];
    return { kind: 'search', count: hits.length, pages: [[...intro, '', open(`\ud83d\udd0e *${label('SEARCH', cfg)}* \u00b7 ${hits.length}`), ...body, end].join('\n')] };
  }

  // ---- everything: ONE message, every command with its full description, nothing cut
  const wantAll = word === 'all' || word === 'full' || !query;
  if (wantAll && !(word === 'categories' || word === 'cats')) {
    const lines = [];
    for (const c of cats) {
      lines.push('', open(title(c)));
      for (const cmd of c.commands) lines.push(row(cmd, prefix, limit, true));
      lines.push(end);
    }
    const foot = ['', `\u203a \`${prefix}${mc} <number>\` one section`, `\u203a \`${prefix}${mc} search <word>\` find a command`];
    const top = [...intro];
    const whole = [...top, ...lines, ...foot].join('\n');
    if (whole.length <= SINGLE_MAX) return { kind: 'all', count: visible.length, pages: [whole] };
    // only if a bot has an enormous command list: split into the fewest big pages
    const groups = paginate(lines, top, foot, SINGLE_MAX);
    return { kind: 'all', count: visible.length, pages: groups.map((g, i) => [...(i === 0 ? top : [head.title]), ...g, ...foot, `_page ${i + 1}/${groups.length}_`].join('\n')) };
  }

  // ---- one category
  if (query && word !== 'categories' && word !== 'cats') {
    const cat = findCategory(cats, word);
    if (cat) {
      const at = cats.indexOf(cat);
      const lines = cat.commands.map((c) => row(c, prefix, limit, true));
      const nav = [];
      if (cats[at + 1]) nav.push(`\u203a next: ${cats[at + 1].emoji} \`${prefix}${mc} ${at + 2}\``);
      nav.push(`\u203a \`${prefix}${mc} categories\` all sections`, `\u203a \`${prefix}${mc}\` the full menu`);
      const foot = [end, '', ...nav];
      const head1 = [...intro, '', open(title(cat))];
      const groups = paginate(lines, head1, foot, SINGLE_MAX);
      return { kind: 'category', category: cat.key, count: cat.commands.length, pages: groups.map((g, i) => [...(i === 0 ? head1 : [open(`${title(cat)} (${i + 1}/${groups.length})`)]), ...g, ...foot].join('\n')) };
    }
    // not a category: treat as a search so a typo still helps
    const hits = search(visible, query).slice(0, 25);
    const body = hits.length ? hits.map((c) => row(c, prefix, limit, true)) : [`Nothing called *${query.slice(0, 30)}*.`];
    return { kind: 'search', count: hits.length, pages: [[...intro, '', open(`\ud83d\udd0e *${label('RESULTS', cfg)}* \u00b7 ${hits.length}`), ...body, end, '', `\u203a \`${prefix}${mc}\` all categories`].join('\n')] };
  }

  // ---- overview: numbered, so `.menu 3` opens a section
  const lines = cats.map((c, i) => `${num(i + 1)} ${c.emoji} ${(c.key.length <= 2 ? c.key.toUpperCase() : c.key.charAt(0).toUpperCase() + c.key.slice(1))} \u00b7 *${c.commands.length}*`);
  const text = [
    ...intro,
    '',
    open(`\ud83d\udcc2 *${label('CATEGORIES', cfg)}*`),
    ...lines,
    end,
    '',
    `\u203a \`${prefix}${mc} <number>\` open a section`,
    `\u203a \`${prefix}${mc} search <word>\` find a command`,
    `\u203a \`${prefix}${mc}\` the full menu`,
  ].join('\n');
  return { kind: 'overview', count: visible.length, pages: [text] };
}

/** Longest line of a built menu, in watermark columns (used by tests and the website). */
function widest(pages) {
  let max = 0;
  for (const p of pages) for (const l of String(p).split('\n')) max = Math.max(max, width(l.replace(/[*_`~]/g, '')));
  return max;
}

// ---- replacing the bot's own .menu -----------------------------------------------------------
// The handler runs every command through microMenu.pick(commandName, command). While `menuReplace`
// is on, a call to one of `menuNames` runs the premium menu instead. If anything at all goes
// wrong the bot's original menu still runs, so a menu bug can never leave users with no menu.
const DEFAULT_NAMES = ['menu'];

function settings() {
  try { return require('./humanize').load() || {}; } catch (_) { return {}; }
}

function namesOf(cfg) {
  const raw = Array.isArray(cfg.menuNames) ? cfg.menuNames : DEFAULT_NAMES;
  const list = raw.map((x) => String(x || '').toLowerCase().replace(/^[.!/#]/, '').trim()).filter(Boolean).slice(0, 8);
  return list.length ? list : DEFAULT_NAMES;
}

function isActive(cfg = settings()) { return cfg.menuReplace === true; }

function pick(commandName, command, cfg) {
  try {
    if (!command || typeof command.execute !== 'function') return command;
    const c = cfg || settings();
    if (!isActive(c)) return command;
    const names = namesOf(c);
    const mine = [commandName, command.name].map((x) => String(x || '').toLowerCase());
    if (command.name === 'micromenu' || !mine.some((n) => names.includes(n))) return command;
    let micro;
    try { micro = require('../commands/general/micromenu.js'); } catch (_) { return command; }
    if (!micro || typeof micro.execute !== 'function') return command;
    return Object.assign(Object.create(command), {
      execute: async (sock, msg, args, extra) => {
        try { return await micro.execute(sock, msg, args, { ...(extra || {}), asMenu: true }); }
        catch (_) { return command.execute(sock, msg, args, extra); }
      },
    });
  } catch (_) { return command; }
}

module.exports = { pick, isActive, namesOf, DEFAULT_NAMES, build, parseDir, fromList, categoriesOf, findCategory, search, widest, ORDER, EMOJI, PAGE_CHARS };
