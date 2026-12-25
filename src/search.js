/**
 * Ladybug Micro Search (v2.0) - a small, dependency-free search engine for everything Micro knows.
 *
 * Local index (BM25 + prefix + fuzzy):
 *   - all 180+ Ladybug bot commands (public/commands.json)
 *   - Micro / Micro OS commands and features
 *   - every setting, preset and API endpoint
 *   - live audit events and user-added notes/FAQ docs
 *
 * Web search:
 *   - DuckDuckGo HTML endpoint (no API key), parsed into title/url/snippet
 *
 * No npm dependencies. Node 18+.
 */
const fs = require('fs');
const path = require('path');
const store = require('./store-supabase');

const PUBLIC = path.join(__dirname, '..', 'public');
const DATA_DIR = process.env.MICRO_DATA_DIR || path.join(__dirname, '..', 'data');
const DOCS_FILE = path.join(DATA_DIR, 'search-docs.json');

const SETTINGS_DOCS = [
  ['mode', 'Pacing speed: fast (~1.2 s cap) or natural (length-based up to ~6 s)'],
  ['limit', 'Flood limit: max commands per sender per 10 seconds (0 = off)'],
  ['chatLimit', 'Per-chat outbound limit: max messages per minute to one chat (0 = off)'],
  ['enabled', 'Master switch for the pacing layer (.human on/off)'],
  ['read', 'Read receipts: send blue ticks after a short jittered pause'],
  ['typing', 'Typing indicator shown while a command runs'],
  ['dedupe', 'Duplicate guard: a message id delivered twice runs once'],
  ['audit', 'Metadata-only audit trail (never message text or phone numbers)'],
  ['warmup', 'Warm-up ramp: fresh install starts at 3 cmds/10 s and ramps up over 72 h'],
  ['quiet', 'Quiet hours: slower natural pacing at night (e.g. 23:00 to 06:00)'],
  ['hours', 'Business hours: outside them pacing goes natural and after-hours note can reply'],
  ['afterHours', 'After-hours auto note sent once per customer per 6 hours'],
  ['split', 'Burst splitting: cut long replies into 2-3 human-sized bubbles'],
  ['splitMin', 'Minimum characters per burst before splitting starts'],
  ['splitMax', 'Maximum bubbles per reply (2-5)'],
  ['think', 'Thinking pause: typing indicator goes composing, paused, composing on waits over 1.5 s'],
  ['vip', 'VIP fast lane: listed numbers always get fast pacing and skip quiet hours'],
  ['watermark', 'AI disclosure tag added to every outgoing text and caption'],
  ['markFont', 'Watermark font: smallcaps, bold, mono, italic, plain, fullwidth, circled, serif, double'],
  ['markFrame', 'Watermark frame: none, box, pill, line, brackets'],
  ['markStyle', 'Watermark style: badge card (not copyable) or plain text'],
  ['markPos', 'Watermark position: top or bottom'],
  ['markTime', 'Append local HH:MM time to the watermark'],
  ['markInvisible', 'Append a zero-width per-install fingerprint to trace leaked screenshots'],
  ['markSub', 'Badge subtitle line, default Ladybug Mini - Ntandomods'],
  ['link', 'Tap link on the badge (https only, GitHub links refused)'],
  ['preset', 'Service preset: advanced, personal, business, regulated (bank)'],
  ['pausedUntil', 'Temporary pause timestamp set by .micro pause'],
  ['chatModes', 'Per-chat overrides: number or jid to fast, natural or off'],
];

const PRESET_DOCS = [
  ['advanced', 'Advanced preset: full feature set, natural pacing, flood limit 10, audit trail, quiet hours 23:00-06:00, badge watermark, burst split, thinking pause, chat limit 20, warm-up'],
  ['personal', 'Personal preset: fast pacing, flood limit 6, duplicate guard on, audit off'],
  ['business', 'Small business preset: natural pacing, flood limit 8, duplicate guard locked, audit trail on'],
  ['regulated', 'Regulated bank preset: AI disclosure tag and audit trail locked on, flood limit locked 1-10, plain text watermark'],
];

const FEATURE_DOCS = [
  ['Micro OS desktop', 'Browser desktop at /os with draggable windows: My Bot, Control Panel, Stats Monitor, Pacing Lab, Watermark Studio, WhatsApp Demo, Health, Audit Log, Commands, Search', '/os'],
  ['Control Panel', 'Edit every Micro setting from Micro OS: pacing, quiet hours, business hours, split, think, VIP, watermark, preset', 'app:settings'],
  ['Pacing Lab', 'Simulate any reply: read delay, typing target, wait time, burst split, timeline', 'app:lab'],
  ['Watermark Studio', 'Live WhatsApp-style preview of the watermark with font, frame, clock and invisible fingerprint', 'app:mark'],
  ['Watermark fit', 'Fit engine: every watermark and menu is measured and kept on one line. Long ruler lines are clamped, the date/tick/clock drop before the name is shortened, no repeated Verified or clock on the card. Smart tagging: once per chat every N minutes, skip short replies, DMs or groups only, rotating taglines. Fit Lab and /api/fit', 'app:mark'],
  ['Premium watermark', 'Premium watermark themes (premium, luxury, neon, verified, minimal, classic, bank, ntandomods, compact), 16 fonts, 15 frames, emoji badge, tagline, signature, clock/date stamps, divider and verified mark via .micro mark or Watermark Studio', 'app:mark'],
  ['WhatsApp Demo', 'Type a message and watch read delay, typing dots and watermarked reply play out', 'app:demo'],
  ['Stats Monitor', 'Live counters: handled, duplicates, flood limited, reads, typing time, latency saved, bursts', 'app:stats'],
  ['Health doctor', 'Health check with warnings across core, plus layer and autopilot; per-chat override editor and settings backup', 'app:health'],
  ['Audit Log', 'Recent metadata-only audit events: config changes, presets, handled, duplicates, limited', 'app:audit'],
  ['Pause and resume', 'Snooze pacing with .micro pause [minutes] or POST /api/pause; auto-resumes; watermark still applies', 'command:micro'],
  ['Per-chat modes', 'Set fast, natural, off or reset pacing for one number with .micro chat <number> <mode>', 'command:micro'],
  ['Autopilot self-healing', 'Failed audio, voice notes, menus, buttons or media fall back to plain text; silent commands are retried and get a notice', 'api:doctor'],
  ['Settings backup', 'Export settings JSON without the install salt and import it back via /api/export and /api/import', 'app:health'],
  ['Pacing API', 'POST /plan returns readDelayMs, typingMs, waitMs and presence for any bot or website widget', 'api:plan'],
  ['Signed auto-updates', 'Bots verify Ed25519 signed core updates from the Micro service; versions only move forward', 'feature:updates'],
  ['Guard and chip', 'Account safety guard: spintax, circuit breaker, daily cap, circadian pacing; one-call chip profiles student, business, bank, advanced, unlimited', 'feature:guard'],
  ['Ladybug API fast downloads', 'Fast download commands backed by lbapi.ntando.bbroot.com: .lbdl, .lbmusic, .lbvideo, .lbsearch, .lblyrics, .lbtranscript, .lbai, .lbimage, .lbtts, .lbstatus with caching and dedupe', 'command:lbdl'],
  ['Utility command pack', 'Unit converter (.unit), hash (.hash), world clock (.clock), reminders (.remind), picker (.pick), dice (.roll), JSON formatter (.json), JWT decoder (.jwt), BMI (.bmi), tip split (.tip), notes (.note), date calculator (.age)', 'command:unit'],
  ['Fun command pack', 'Magic 8 ball (.8ball), Would You Rather (.wyr), plus truth, dare, jokes, memes and ship commands', 'command:8ball'],
  ['Automations', 'Timed rules at HH:MM on chosen weekdays: pause, resume, mode, preset or per-chat mode. Managed in Micro OS Automations app or /api/automations', 'app:auto'],
  ['Webhooks', 'POST notifications to your URLs on settings.change, preset.change, pause, resume, chat.mode, watermark, automation.run, signed with HMAC-SHA256 (X-Micro-Signature)', 'app:auto'],
  ['Metrics', 'JSON metrics at /api/metrics and Prometheus text at /metrics: handled, duplicates, limited, reads, typed, bursts, avg typing, uptime', 'api:metrics'],
  ['MCP servers', 'Connect Model Context Protocol servers over stdio: RapidAPI Hub web access via mcp-remote, list tools, call tools. APIs /api/mcp, /api/mcp/connect, /api/mcp/call; Micro OS MCP app', 'app:mcp'],
];

const API_DOCS = [
  ['GET /healthz', 'Health check for Render: ok, service, mode, enabled'],
  ['POST /plan', 'Pacing API: text, mode, elapsedMs returns readDelayMs, typingMs, waitMs, presence'],
  ['GET /api/status', 'Public overview: enabled, mode, preset, stats, watermark, paused, chatModes, doctor'],
  ['GET /api/doctor', 'Health check with warnings and info'],
  ['GET /api/settings', 'Full settings and presets (token when configured)'],
  ['POST /api/settings', 'Patch settings, preset locks enforced'],
  ['POST /api/preset', 'Apply a service preset: advanced, personal, business, regulated'],
  ['POST /api/simulate', 'Simulate pacing for text, mode, elapsedMs, split'],
  ['POST /api/mark-preview', 'Preview watermark with a settings patch'],
  ['POST /api/pause', 'Pause for minutes or resume with 0'],
  ['POST /api/chat-mode', 'Set per-chat mode fast, natural, off or reset'],
  ['GET /api/export', 'Export settings backup without the salt'],
  ['POST /api/import', 'Import a settings backup'],
  ['GET /api/audit', 'Recent audit events, metadata only'],
  ['GET /api/search', 'Search everything local: commands, settings, features, API, audit, docs'],
  ['GET /api/search/suggest', 'Type-ahead suggestions for the search box'],
  ['GET /api/websearch', 'Web search via DuckDuckGo: title, url, snippet, host'],
  ['GET /api/search/stats', 'Index size, vocabulary size and document counts'],
  ['GET /api/metrics', 'JSON metrics: stats, search, paused, webhooks, automations'],
  ['GET /metrics', 'Prometheus text metrics'],
  ['GET /api/automations', 'List timed automation rules (token)'],
  ['POST /api/automations', 'Add or update a timed rule (token)'],
  ['GET /api/webhooks', 'List webhooks and recent deliveries (token)'],
  ['GET /api/mcp', 'List MCP servers, status and tools (token)'],
  ['POST /api/mcp/connect', 'Connect one or all MCP servers (token)'],
  ['POST /api/mcp/call', 'Call an MCP tool with arguments (token)'],
  ['POST /api/webhooks', 'Add a webhook (token)'],
  ['POST /api/search/docs', 'Add a custom search document (note, FAQ, link)'],
  ['DELETE /api/search/docs', 'Remove a custom search document by id'],
];

const MICRO_COMMAND_DOCS = [
  ['human', '.human on|off|fast|natural|read on|off|typing on|off|dedupe on|off|limit N|quiet HH:MM HH:MM|quiet off|preset ...|hours ...|afterhours ...|audit|stats|split|think|chatlimit|warmup|vip|mark', 'Owner command for Ladybug Micro pacing, presets and watermark'],
  ['micro pause', '.micro pause [minutes] - snooze pacing (default 60, max 1440), auto-resumes', 'Pause pacing'],
  ['micro resume', '.micro resume - resume pacing immediately', 'Resume pacing'],
  ['micro chat', '.micro chat <number> fast|natural|off|reset and .micro chat list', 'Per-chat pacing overrides'],
  ['micro doctor', '.micro doctor - health check with warnings', 'Micro Plus health check'],
  ['micro status', '.micro status - pause and overrides summary', 'Micro Plus status'],
  ['micro menu', '.micro menu on|off|status | names menu,help (make the premium menu answer to your own .menu)', 'Premium menu replaces the bot menu'],
  ['micro mark', '.micro mark theme classic|premium|luxury|neon|minimal|verified|bank|ntandomods|compact | on|off | preview', 'Premium watermark controls'],
  ['micro mark lint', '.micro mark lint | fit on|off|<width> | rule <n> | thumb ntandomods|ladybug|none | every <min> | minchars <n> | chats all|private|groups | taglines add|clear', 'Watermark fit check and smart tagging'],
  ['micro', '.micro - Micro Plus command list (owner only)', 'Micro Plus commands'],
];

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

function loadCommands() {
  const list = loadJson(path.join(PUBLIC, 'commands.json'), []);
  return Array.isArray(list) ? list : [];
}

function loadCustomDocs() {
  if (store.isConfigured()) { const d = store.getDoc('search-docs'); return Array.isArray(d) ? d : []; }
  const list = loadJson(DOCS_FILE, []);
  return Array.isArray(list) ? list : [];
}

function saveCustomDocs(list) {
  if (store.isConfigured()) return store.saveDoc('search-docs', list);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DOCS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, DOCS_FILE);
    return true;
  } catch (_) { return false; }
}

/** Build the full local document set. `extra` can inject live audit events. */
function buildDocs(extra = []) {
  const docs = [];
  for (const c of loadCommands()) {
    docs.push({
      id: 'cmd:' + c.name,
      type: 'command',
      title: '.' + c.name + (c.category ? ' (' + c.category + ')' : ''),
      text: [c.description || '', c.usage || '', (c.aliases || []).join(' '), c.category || ''].join(' '),
      tags: ['command', 'bot', c.category || '', ...(c.aliases || [])].filter(Boolean),
      meta: { name: c.name, category: c.category, usage: c.usage, description: c.description, aliases: c.aliases || [] },
      route: 'command:' + c.name,
    });
  }
  for (const [key, desc] of SETTINGS_DOCS) {
    docs.push({ id: 'setting:' + key, type: 'setting', title: 'Setting: ' + key, text: key + ' ' + desc, tags: ['setting', 'config', key], meta: { key, description: desc }, route: 'app:settings' });
  }
  for (const [id, desc] of PRESET_DOCS) {
    docs.push({ id: 'preset:' + id, type: 'preset', title: 'Preset: ' + id, text: id + ' ' + desc, tags: ['preset', 'profile', id], meta: { id, description: desc }, route: 'app:settings' });
  }
  for (const [title, desc, route] of FEATURE_DOCS) {
    docs.push({ id: 'feature:' + title.toLowerCase().replace(/\s+/g, '-'), type: 'feature', title, text: title + ' ' + desc, tags: ['feature', 'micro', 'os'], meta: { description: desc }, route });
  }
  for (const [title, desc] of API_DOCS) {
    docs.push({ id: 'api:' + title, type: 'api', title, text: title + ' ' + desc, tags: ['api', 'endpoint', 'http'], meta: { description: desc }, route: 'app:commands' });
  }
  for (const [name, usage, desc] of MICRO_COMMAND_DOCS) {
    docs.push({ id: 'mcmd:' + name, type: 'command', title: name, text: [name, usage, desc].join(' '), tags: ['micro', 'command', 'owner'], meta: { usage, description: desc }, route: 'command:micro' });
  }
  for (const d of loadCustomDocs()) {
    docs.push({
      id: d.id || ('doc:' + Math.random().toString(36).slice(2)),
      type: d.type || 'doc',
      title: d.title || 'Untitled note',
      text: [d.title || '', d.text || '', (d.tags || []).join(' ')].join(' '),
      tags: ['doc', ...(d.tags || [])],
      meta: { text: d.text || '', url: d.url || '', custom: true },
      route: d.url || 'app:search',
    });
  }
  for (const e of extra || []) {
    const label = String(e.type || e.e || 'event');
    const detail = JSON.stringify(e);
    docs.push({ id: 'audit:' + (e.t || '') + ':' + label, type: 'audit', title: 'Audit: ' + label, text: label + ' ' + detail, tags: ['audit', 'event', label], meta: e, route: 'app:audit' });
  }
  return docs;
}

/* ------------------------------ tokenizer ------------------------------ */

const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'is', 'it', 'with', 'how', 'do', 'i', 'my', 'can', 'you', 'me', 'what', 'this', 'that']);

function tokenize(text, { keepStop = false } = {}) {
  const raw = String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const parts = raw.split(/[^a-z0-9\u00c0-\uffff]+/i).filter(Boolean);
  const out = [];
  for (const p of parts) {
    // CJK sequences: index each character and bigrams so Chinese/Japanese search works
    if (/[\u3040-\u30ff\u3400-\u9fff]/.test(p)) {
      const chars = [...p];
      for (const ch of chars) out.push(ch);
      for (let i = 0; i < chars.length - 1; i++) out.push(chars[i] + chars[i + 1]);
      continue;
    }
    if (p.length < 2 && !/^\d$/.test(p)) continue;
    if (!keepStop && STOP.has(p)) continue;
    out.push(p);
  }
  return out;
}

function levenshtein(a, b, max = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/* ------------------------------ index + BM25 ------------------------------ */

function buildIndex(docs) {
  const postings = new Map(); // term -> Map(docIdx -> {tf, fields})
  const df = new Map();
  const lengths = [];
  const titles = [];
  let totalLen = 0;
  docs.forEach((doc, i) => {
    const titleTokens = tokenize(doc.title);
    const tagTokens = tokenize((doc.tags || []).join(' '));
    const bodyTokens = tokenize(doc.text);
    const all = [...titleTokens, ...titleTokens, ...tagTokens, ...bodyTokens]; // title weighted x2
    lengths.push(all.length || 1);
    totalLen += all.length || 1;
    titles.push(new Set(titleTokens));
    for (const term of all) {
      let m = postings.get(term);
      if (!m) { m = new Map(); postings.set(term, m); }
      m.set(i, (m.get(i) || 0) + 1);
    }
    for (const term of new Set(all)) df.set(term, (df.get(term) || 0) + 1);
  });
  return { docs, postings, df, lengths, titles, avgLen: docs.length ? totalLen / docs.length : 1, N: docs.length };
}

const K1 = 1.4, B = 0.72;

function scoreDoc(idx, docIdx, qTokens, index, exactPhrase) {
  let score = 0;
  const len = index.lengths[docIdx];
  const titleSet = index.titles[docIdx];
  for (const q of qTokens) {
    const variants = [{ term: q, w: 1 }];
    // prefix and fuzzy expansions over vocabulary
    for (const term of index.postings.keys()) {
      if (term === q) continue;
      if (term.startsWith(q) && q.length >= 2) variants.push({ term, w: 0.55 });
      else if (q.length >= 4 && term.length >= 4 && Math.abs(term.length - q.length) <= 1 && levenshtein(q, term, 1) <= 1) variants.push({ term, w: 0.4 });
    }
    for (const { term, w } of variants) {
      const posting = index.postings.get(term);
      if (!posting) continue;
      const tf = posting.get(docIdx);
      if (!tf) continue;
      const df = index.df.get(term) || 1;
      const idf = Math.log(1 + (index.N - df + 0.5) / (df + 0.5));
      const norm = tf * (K1 + 1) / (tf + K1 * (1 - B + B * len / index.avgLen));
      let s = idf * norm * w;
      if (titleSet.has(q) || [...titleSet].some((t) => t === term || t.startsWith(q))) s *= 2.2;
      score += s;
    }
  }
  const doc = index.docs[docIdx];
  if (exactPhrase) {
    const hay = (doc.title + ' ' + doc.text).toLowerCase();
    if (hay.includes(exactPhrase)) score *= 1.6;
  }
  if (doc.type === 'setting' && qTokens.some((q) => doc.title.toLowerCase().includes(q))) score *= 1.3;
  return score;
}

function makeSnippet(doc, qTokens) {
  const body = String(doc.meta && doc.meta.description ? doc.meta.description : (doc.meta && doc.meta.text ? doc.meta.text : doc.text));
  const clean = body.replace(/\s+/g, ' ').trim();
  if (clean.length <= 160) return clean;
  const lower = clean.toLowerCase();
  let at = -1;
  for (const q of qTokens) { const i = lower.indexOf(q); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return clean.slice(0, 157) + '...';
  const start = Math.max(0, at - 50);
  return (start ? '...' : '') + clean.slice(start, start + 160) + (start + 160 < clean.length ? '...' : '');
}

/**
 * Search local documents.
 * opts: { type, limit, audit }
 */
function search(query, opts = {}) {
  const t0 = Date.now();
  const q = String(query || '').trim();
  if (!q) return { query: q, results: [], total: 0, tookMs: 0, suggestions: [] };
  const docs = buildDocs(opts.audit || []);
  const index = buildIndex(docs);
  const qTokens = tokenize(q);
  if (!qTokens.length) return { query: q, results: [], total: 0, tookMs: Date.now() - t0, suggestions: [] };
  const phrase = q.toLowerCase();
  const limit = Math.max(1, Math.min(50, Number(opts.limit) || 12));
  const scored = [];
  for (let i = 0; i < docs.length; i++) {
    if (opts.type && opts.type !== 'all' && docs[i].type !== opts.type) continue;
    const score = scoreDoc(q, i, qTokens, index, phrase);
    if (score > 0) scored.push({ i, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const results = scored.slice(0, limit).map(({ i, score }) => {
    const d = docs[i];
    return {
      id: d.id, type: d.type, title: d.title, snippet: makeSnippet(d, qTokens),
      tags: d.tags, route: d.route, score: Math.round(score * 100) / 100, meta: d.meta,
    };
  });
  return {
    query: q,
    results,
    total: scored.length,
    tookMs: Date.now() - t0,
    suggestions: results.length < 3 ? suggest(q, docs, index) : [],
    counts: countTypes(docs),
  };
}

function countTypes(docs) {
  const out = {};
  for (const d of docs) out[d.type] = (out[d.type] || 0) + 1;
  return out;
}

function suggest(query, docsOverride, indexOverride) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const docs = docsOverride || buildDocs();
  const index = indexOverride || buildIndex(docs);
  const seen = new Set();
  const out = [];
  const add = (text, type) => {
    const key = text.toLowerCase();
    if (seen.has(key) || out.length >= 8) return;
    seen.add(key);
    out.push({ text, type });
  };
  // titles first
  for (const d of docs) {
    const title = d.title.replace(/^\./, '');
    if (title.toLowerCase().startsWith(q)) add(title, d.type);
  }
  // vocabulary prefixes
  for (const term of index.postings.keys()) {
    if (term.startsWith(q) && term.length >= 2 && term !== q) add(term, 'term');
    if (out.length >= 8) break;
  }
  return out;
}

function stats(extra = []) {
  const docs = buildDocs(extra);
  const index = buildIndex(docs);
  return {
    docs: docs.length,
    types: countTypes(docs),
    terms: index.postings.size,
    customDocs: loadCustomDocs().length,
    avgTokens: Math.round(index.avgLen),
  };
}

/* ------------------------------ custom docs ------------------------------ */

function addDoc(doc) {
  if (!doc || typeof doc !== 'object' || !String(doc.title || '').trim()) return { ok: false, error: 'title is required' };
  const list = loadCustomDocs();
  const entry = {
    id: String(doc.id || ('doc-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6))).slice(0, 80),
    title: String(doc.title).slice(0, 160),
    text: String(doc.text || doc.description || '').slice(0, 4000),
    tags: Array.isArray(doc.tags) ? doc.tags.map((t) => String(t).slice(0, 30)).slice(0, 10) : [],
    url: doc.url ? String(doc.url).slice(0, 500) : '',
    type: 'doc',
    addedAt: Date.now(),
  };
  const idx = list.findIndex((d) => d.id === entry.id);
  if (idx >= 0) list[idx] = entry; else list.push(entry);
  if (list.length > 200) list.shift();
  if (!saveCustomDocs(list)) return { ok: false, error: 'could not save' };
  return { ok: true, doc: entry };
}

function removeDoc(id) {
  const list = loadCustomDocs();
  const next = list.filter((d) => d.id !== String(id));
  if (next.length === list.length) return { ok: false, error: 'not found' };
  saveCustomDocs(next);
  return { ok: true };
}

/* ------------------------------ web search ------------------------------ */

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanUrl(href) {
  let u = String(href || '').trim();
  if (u.startsWith('//')) u = 'https:' + u;
  const l = u.indexOf('/l/?uddg=');
  if (l >= 0) {
    try { u = decodeURIComponent(u.slice(l + '/l/?uddg='.length).split('&')[0]); } catch (_) { /* keep */ }
  }
  return u;
}

/** Parse DuckDuckGo HTML results. Exported for tests. */
function parseDuckDuckGo(html) {
  const out = [];
  const blocks = String(html || '').split(/<div[^>]+class="[^"]*result__body[^"]*"/i).slice(1);
  for (const b of blocks) {
    const a = b.match(/<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!a) continue;
    const url = cleanUrl(decodeEntities(a[1]));
    if (!/^https?:\/\//i.test(url)) continue;
    const title = decodeEntities(a[2]);
    const sn = b.match(/<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i) || b.match(/<div[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const snippet = sn ? decodeEntities(sn[1]) : '';
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (_) { /* ignore */ }
    out.push({ title, url, snippet, host });
  }
  // dedupe by url
  const seen = new Set();
  return out.filter((r) => { if (seen.has(r.url)) return false; seen.add(r.url); return true; });
}

/** Parse Bing's RSS search feed. Exported for tests. */
function parseBingRss(xml) {
  const out = [];
  const items = String(xml || '').match(/<item>([\s\S]*?)<\/item>/gi) || [];
  for (const item of items) {
    const title = decodeEntities((item.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const url = decodeEntities((item.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '');
    const snippet = decodeEntities((item.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '');
    if (!title || !/^https?:\/\//i.test(url)) continue;
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (_) { /* ignore */ }
    out.push({ title, url, snippet, host });
  }
  const seen = new Set();
  return out.filter((r) => { if (seen.has(r.url)) return false; seen.add(r.url); return true; });
}

async function fetchText(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 9000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
        'accept': 'application/rss+xml,application/xml,text/xml,text/html;q=0.9,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.8',
      },
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally { clearTimeout(timer); }
}

async function webSearch(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { query: q, results: [], tookMs: 0 };
  const t0 = Date.now();
  const limit = Math.max(1, Math.min(20, Number(opts.limit) || 8));
  const timeout = Number(opts.timeoutMs) || 9000;
  let lastErr = null;
  // Provider 1: Bing RSS (fast, no key, no anti-bot page).
  try {
    const xml = await fetchText('https://www.bing.com/search?format=rss&count=' + Math.max(10, limit) + '&q=' + encodeURIComponent(q), timeout);
    const results = parseBingRss(xml).slice(0, limit);
    if (results.length) return { query: q, results, tookMs: Date.now() - t0, source: 'bing' };
  } catch (e) { lastErr = e; }
  // Provider 2: DuckDuckGo HTML (fallback).
  try {
    const html = await fetchText('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), timeout);
    const results = parseDuckDuckGo(html).slice(0, limit);
    if (results.length) return { query: q, results, tookMs: Date.now() - t0, source: 'duckduckgo' };
  } catch (e) { lastErr = e; }
  return {
    query: q, results: [], tookMs: Date.now() - t0,
    error: lastErr ? (lastErr.name === 'AbortError' ? 'web search timed out' : (lastErr.message || 'web search failed')) : 'no web results',
  };
}

module.exports = {
  tokenize, levenshtein, buildDocs, buildIndex, search, suggest, stats,
  addDoc, removeDoc, webSearch, parseDuckDuckGo, parseBingRss, SETTINGS_DOCS,
};
