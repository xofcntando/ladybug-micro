/**
 * Ntando Till (POS) integration for Ladybug Micro.
 *
 * Zero dependencies: uses plain fetch. A till connection is configured per chat
 * with `.till link <url> <api-key>` (stored in the Micro data store) or globally
 * with TIL_URL + TIL_API_KEY. The till expects the API key in the X-API-Key
 * header (the same header /api/v1/sales and /api/v1/stock already use).
 */
const fs = require('fs');
const path = require('path');
const store = require('./store-supabase');

const DATA_DIR = process.env.MICRO_DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'till.json');
const ALERTS_FILE = path.join(DATA_DIR, 'till-alerts.json');
const ALERT_TYPES = ['daily-summary', 'low-stock', 'large-sale', 'shift-closed'];
const MAX_ALERTS = 200;

const state = { lastCheck: 0, lastOk: false, lastError: '' };

function readLocal(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}
function writeLocal(file, data) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch (_) { return false; }
}

function loadLinks() {
  if (store.isConfigured()) {
    const d = store.getDoc('till_links');
    return d && typeof d === 'object' ? d : {};
  }
  const d = readLocal(FILE, {});
  return d && typeof d === 'object' ? d : {};
}
function saveLinks(links) {
  if (store.isConfigured()) return store.saveDoc('till_links', links);
  return writeLocal(FILE, links);
}

const cleanChat = (chatId) => String(chatId || 'default').trim() || 'default';
const cleanUrl = (url) => String(url || '').trim().replace(/\/+$/, '');

/** Resolve the till connection for a chat (saved link wins over env). */
function getConfig(chatId) {
  const links = loadLinks();
  const saved = links[cleanChat(chatId)] || links.default;
  if (saved && saved.url) return { url: cleanUrl(saved.url), apiKey: String(saved.apiKey || ''), source: 'link' };
  const url = cleanUrl(process.env.TIL_URL);
  const apiKey = String(process.env.TIL_API_KEY || '').trim();
  if (url) return { url, apiKey, source: 'env' };
  return null;
}

function isConfigured(chatId) {
  const c = getConfig(chatId);
  return !!(c && c.url && c.apiKey);
}

function link(chatId, url, apiKey) {
  const clean = cleanUrl(url);
  const key = String(apiKey || '').trim();
  if (!/^https?:\/\/[^\s]+$/i.test(clean)) return { ok: false, error: 'Till URL must start with http:// or https://' };
  if (!key) return { ok: false, error: 'An API key is required' };
  const links = loadLinks();
  links[cleanChat(chatId)] = { url: clean, apiKey: key, updatedAt: Date.now() };
  if (!saveLinks(links)) return { ok: false, error: 'Could not save the till link' };
  return { ok: true, url: clean, chat: cleanChat(chatId) };
}

function unlink(chatId) {
  const links = loadLinks();
  const key = cleanChat(chatId);
  if (!links[key]) return { ok: false, error: 'No till is linked in this chat' };
  delete links[key];
  saveLinks(links);
  return { ok: true };
}

async function request(chatId, endpoint, opts = {}) {
  const cfg = getConfig(chatId);
  if (!cfg || !cfg.url) {
    const err = new Error('Ntando Till is not configured. Use .till link <url> <api-key> or set TIL_URL and TIL_API_KEY.');
    err.code = 'TILL_UNCONFIGURED';
    throw err;
  }
  if (!cfg.apiKey) {
    const err = new Error('Ntando Till API key is missing. Use .till link <url> <api-key> or set TIL_API_KEY.');
    err.code = 'TILL_UNCONFIGURED';
    throw err;
  }
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(opts.query || {})) {
    if (v === undefined || v === null || v === '') continue;
    qs.set(k, String(v));
  }
  const url = `${cfg.url}${endpoint}${qs.toString() ? '?' + qs.toString() : ''}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(opts.timeoutMs) || 15000);
  if (timer.unref) timer.unref();
  try {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers: {
        'accept': 'application/json',
        'X-API-Key': cfg.apiKey,
        ...(opts.body ? { 'content-type': 'application/json' } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    if (!res.ok) {
      const msg = (data && (data.error || data.message)) || `HTTP ${res.status}`;
      const err = new Error(String(msg).slice(0, 200));
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Ntando Till did not respond in time');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------ client ------------------------------ */

async function getSummary(chatId, date) {
  return request(chatId, '/api/v1/summary', { query: { date } });
}
async function getTopSellers(chatId, date, limit = 5) {
  const data = await request(chatId, '/api/v1/top-sellers', { query: { date, limit } });
  return Array.isArray(data) ? data : (data && data.items) || [];
}
async function getLowStock(chatId) {
  const data = await request(chatId, '/api/v1/low-stock');
  return data && Array.isArray(data.items) ? data.items : [];
}
async function getTurnover(chatId, period = 'day', date) {
  return request(chatId, '/api/v1/turnover', { query: { period, date } });
}
async function getProfitLoss(chatId, period = 'month', date) {
  return request(chatId, '/api/v1/pnl', { query: { period, date } });
}
async function getShifts(chatId, date) {
  return request(chatId, '/api/v1/shifts', { query: { date } });
}
async function findOrder(chatId, ref) {
  return request(chatId, '/api/v1/orders/find', { query: { ref } });
}
function receiptUrl(chatId, token) {
  const cfg = getConfig(chatId);
  if (!cfg || !cfg.url) {
    const err = new Error('Ntando Till is not configured. Use .till link <url> <api-key>.');
    err.code = 'TILL_UNCONFIGURED';
    throw err;
  }
  return `${cfg.url}/r/${encodeURIComponent(String(token || ''))}`;
}

/** Ping the till health endpoint and remember the result for /api/till/status. */
async function status(chatId) {
  const cfg = getConfig(chatId);
  const configured = !!(cfg && cfg.url && cfg.apiKey);
  state.lastCheck = Date.now();
  if (!configured) {
    state.lastOk = false;
    state.lastError = 'not configured';
    return { configured: false, url: cfg ? cfg.url : null, source: cfg ? cfg.source : null, lastCheck: state.lastCheck, ok: false };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    if (timer.unref) timer.unref();
    let res;
    try {
      res = await fetch(`${cfg.url}/api/health`, { headers: { accept: 'application/json' }, signal: controller.signal });
    } finally { clearTimeout(timer); }
    state.lastOk = !!res.ok;
    state.lastError = res.ok ? '' : `HTTP ${res.status}`;
  } catch (e) {
    state.lastOk = false;
    state.lastError = e.name === 'AbortError' ? 'timeout' : (e.message || 'unreachable');
  }
  return { configured: true, url: cfg.url, source: cfg.source, lastCheck: state.lastCheck, ok: state.lastOk, error: state.lastError || undefined };
}

/* ---------------------------- formatters ---------------------------- */

const money = (n) => `$${(Number(n) || 0).toFixed(2)}`;
const today = () => new Date().toISOString().slice(0, 10);

function formatSummary(data, date) {
  if (!data) return '🏪 *Ntando Till* — no data returned.';
  const t = data.totals || {};
  const methods = (data.by_method || data.byMethod || []).map((m) => `${m.payment_method || m.method || 'other'} ${money(m.sales ?? m.amount)}`);
  const top = (data.top_items || data.topItems || []).slice(0, 3).map((i, n) => `${n + 1}. ${i.name} ×${Number(i.qty) || 0} (${money(i.sales)})`);
  const lines = [
    `🏪 *Ntando Till — ${data.date || date || today()}*`,
    `💰 Gross: *${money(t.gross ?? t.sales)}*`,
    `🧾 Orders: *${Number(t.orders) || 0}*`,
    `📊 Average ticket: *${money(t.avg_ticket)}*`,
    methods.length ? `💳 Payment mix: ${methods.join(' · ')}` : '',
    top.length ? `🔥 Top sellers:\n${top.join('\n')}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

function formatStock(items, limit = 10) {
  const list = (items || []).slice(0, limit);
  if (!list.length) return '📦 *Ntando Till stock* — nothing is low right now.';
  const lines = list.map((i) => `• ${i.name} — ${Number(i.stock_qty ?? i.stock) || 0} left${i.suggested_qty ? `, reorder ${i.suggested_qty}` : ''}`);
  return `📦 *Low stock / reorder* (${list.length})\n${lines.join('\n')}`;
}

function formatTurnover(data, period) {
  if (!data) return '📈 *Ntando Till turnover* — no data returned.';
  const cur = data.current || data;
  const lines = [
    `📈 *Turnover — ${data.period || period || 'day'}* (${data.from || ''}${data.to && data.to !== data.from ? ' → ' + data.to : ''})`,
    `💵 Net receipts: *${money(cur.net_receipts ?? cur.gross ?? cur.turnover)}*`,
    `🧾 Orders: *${Number(cur.orders) || 0}* · Avg: *${money(cur.avg_ticket)}*`,
    cur.turnover !== undefined ? `📊 Ex VAT: *${money(cur.turnover)}*` : '',
    data.change && data.change.turnover !== null && data.change.turnover !== undefined ? `↔️ vs previous: ${data.change.turnover}%` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

function formatPnl(data, period) {
  if (!data) return '📉 *Ntando Till P&L* — no data returned.';
  return [
    `📉 *Profit & loss — ${data.period || period || 'month'}* (${data.from || ''}${data.to && data.to !== data.from ? ' → ' + data.to : ''})`,
    `💵 Turnover: *${money(data.turnover)}*`,
    `📦 Cost of sales: *${money(data.cost_of_sales)}*`,
    `📈 Gross profit: *${money(data.gross_profit)}* (${Number(data.gross_margin_pct) || 0}%)`,
    `🧾 Expenses: *${money(data.expenses)}*`,
    `✅ Net profit: *${money(data.net_profit)}* (${Number(data.net_margin_pct) || 0}%)`,
  ].join('\n');
}

function formatShifts(data) {
  const shifts = Array.isArray(data) ? data : (data && (data.shifts || data.items)) || [];
  if (!shifts.length) return '🕒 *Ntando Till shifts* — no shifts found.';
  const open = shifts.filter((s) => s.status === 'open');
  const lines = shifts.slice(0, 10).map((s) => {
    const who = s.operator || s.full_name || s.username || 'operator';
    const where = s.premises || s.premises_name || '';
    const base = `• ${where ? where + ' · ' : ''}${who} — *${s.status}*`;
    if (s.status === 'open') return `${base} · float ${money(s.opening_float)}`;
    return `${base} · variance ${money(s.variance)} (expected ${money(s.expected_cash)}, counted ${money(s.counted_cash)})`;
  });
  return `🕒 *Shifts* — ${open.length} open of ${shifts.length}\n${lines.join('\n')}`;
}

function formatReceipt(data) {
  if (!data) return '🧾 Receipt not found.';
  const o = data.order || data;
  const link = data.share_url || data.receipt_url || data.url || '';
  return [
    `🧾 *Receipt ${o.ref || o.order_ref || ''}*`,
    `💰 Total: *${money(o.total)}*${o.payment_method ? ` · ${o.payment_method}` : ''}`,
    link ? `🔗 ${link}` : '',
  ].filter(Boolean).join('\n');
}

/* ----------------------------- alerts ------------------------------- */

function loadAlerts() {
  if (store.isConfigured()) {
    const d = store.getDoc('till_alerts');
    return Array.isArray(d) ? d : [];
  }
  const d = readLocal(ALERTS_FILE, []);
  return Array.isArray(d) ? d : [];
}
function saveAlerts(list) {
  const bounded = list.slice(-MAX_ALERTS);
  if (store.isConfigured()) return store.saveDoc('till_alerts', bounded);
  return writeLocal(ALERTS_FILE, bounded);
}

/** Queue a till alert notification for the bot/webhook to pick up. */
function queueAlert({ type, text, chatJid, at } = {}) {
  const kind = String(type || 'daily-summary');
  if (!ALERT_TYPES.includes(kind)) return { ok: false, error: 'type must be one of ' + ALERT_TYPES.join(', ') };
  const body = String(text || '').trim();
  if (!body) return { ok: false, error: 'text is required' };
  const list = loadAlerts();
  const id = 'ta-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const entry = { id, type: kind, text: body.slice(0, 2000), chatJid: chatJid ? String(chatJid).slice(0, 80) : null, at: at || new Date().toISOString() };
  list.push(entry);
  if (!saveAlerts(list)) return { ok: false, error: 'could not save alert' };
  return { ok: true, alert: entry };
}
function listAlerts(after) {
  const list = loadAlerts();
  if (!after) return list;
  const idx = list.findIndex((a) => a.id === String(after));
  return idx >= 0 ? list.slice(idx + 1) : list;
}
function clearAlerts() { return saveAlerts([]); }

function resetState() {
  state.lastCheck = 0;
  state.lastOk = false;
  state.lastError = '';
}

module.exports = {
  ALERT_TYPES,
  getConfig,
  isConfigured,
  link,
  unlink,
  request,
  getSummary,
  getTopSellers,
  getLowStock,
  getTurnover,
  getProfitLoss,
  getShifts,
  findOrder,
  receiptUrl,
  status,
  formatSummary,
  formatStock,
  formatTurnover,
  formatPnl,
  formatShifts,
  formatReceipt,
  queueAlert,
  listAlerts,
  clearAlerts,
  resetState,
  _reset: () => { resetState(); },
};
