const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
process.env.MICRO_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'till-'));
delete process.env.TIL_URL;
delete process.env.TIL_API_KEY;
delete process.env.MICRO_TOKEN;
process.env.TIL_ALERT_SECRET = 'test-secret';

const till = require('../src/till');
const command = require('../src/command');
const { handle } = require('../src/server');

(async () => {
  // ---------- unconfigured ----------
  till._reset();
  assert.strictEqual(till.isConfigured('chat1'), false);
  let err = null;
  try { await till.getSummary('chat1'); } catch (e) { err = e; }
  assert.ok(err && err.code === 'TILL_UNCONFIGURED', 'graceful unconfigured error');
  const replies = [];
  const extra = (o = {}) => ({ from: 'chat1', isOwner: true, reply: async (t) => { replies.push(String(t)); return t; }, ...o });
  await command.till.execute({}, {}, [], extra());
  assert.ok(/not configured/i.test(replies.pop()), 'command explains missing till');

  // ---------- link / unlink validation ----------
  assert.strictEqual(till.link('chat1', 'ftp://x', 'k').ok, false);
  assert.strictEqual(till.link('chat1', 'https://til.example', '').ok, false);
  assert.ok(till.link('chat1', 'https://til.example/', 'til_key_123').ok);
  assert.strictEqual(till.isConfigured('chat1'), true);
  const cfg = till.getConfig('chat1');
  assert.strictEqual(cfg.url, 'https://til.example');
  assert.strictEqual(cfg.apiKey, 'til_key_123');
  assert.strictEqual(cfg.source, 'link');

  // ---------- mock fetch: client + header ----------
  const calls = [];
  const mockData = {
    '/api/v1/summary': { date: '2026-12-24', totals: { gross: 120.5, orders: 12, avg_ticket: 10.04, discounts: 2 }, by_method: [{ payment_method: 'cash', sales: 80 }, { payment_method: 'card', sales: 40.5 }], top_items: [{ name: '2 Piece Chicken', qty: 9, sales: 45 }, { name: 'Chips', qty: 7, sales: 10.5 }, { name: 'Cola', qty: 5, sales: 5 }] },
    '/api/v1/top-sellers': { items: [{ name: '2 Piece Chicken', qty: 9, sales: 45 }] },
    '/api/v1/low-stock': { items: [{ name: 'Chips', stock_qty: 2, low_stock_at: 5, suggested_qty: 8 }] },
    '/api/v1/turnover': { period: 'week', from: '2026-12-21', to: '2026-12-27', current: { orders: 50, net_receipts: 500, turnover: 450, avg_ticket: 10 }, previous: { turnover: 400 }, change: { turnover: 12.5 } },
    '/api/v1/pnl': { period: 'month', from: '2026-12-01', to: '2026-12-31', turnover: 1000, cost_of_sales: 400, gross_profit: 600, gross_margin_pct: 60, expenses: 100, net_profit: 500, net_margin_pct: 50 },
    '/api/v1/shifts': { shifts: [{ premises: 'Store 1', operator: 'Tino', status: 'open', opening_float: 20 }, { premises: 'Store 1', operator: 'Ada', status: 'closed', variance: 1.5, expected_cash: 100, counted_cash: 101.5 }] },
    '/api/v1/orders/find': { order: { ref: 'ST1-20261224-0001', total: 12.5, payment_method: 'cash', invoice_token: 'tok123' }, share_url: 'https://til.example/r/tok123' },
    '/api/health': { ok: true },
  };
  global.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    calls.push({ url, path: u.pathname, headers: opts.headers || {}, body: opts.body });
    const body = mockData[u.pathname] || { error: 'not found' };
    return { ok: u.pathname in mockData, status: u.pathname in mockData ? 200 : 404, text: async () => JSON.stringify(body), json: async () => body };
  };
  const summary = await till.getSummary('chat1', '2026-12-24');
  assert.strictEqual(summary.totals.gross, 120.5);
  assert.strictEqual(calls[0].headers['X-API-Key'], 'til_key_123', 'sends X-API-Key header');
  assert.ok(calls[0].url.includes('/api/v1/summary?date=2026-12-24'));
  const top = await till.getTopSellers('chat1', '2026-12-24', 3);
  assert.strictEqual(top[0].name, '2 Piece Chicken');
  const low = await till.getLowStock('chat1');
  assert.strictEqual(low[0].suggested_qty, 8);
  const turn = await till.getTurnover('chat1', 'week');
  assert.strictEqual(turn.current.turnover, 450);
  const pnl = await till.getProfitLoss('chat1', 'month');
  assert.strictEqual(pnl.net_profit, 500);
  const shifts = await till.getShifts('chat1');
  assert.strictEqual(shifts.shifts.length, 2);
  const found = await till.findOrder('chat1', 'ST1-20261224-0001');
  assert.strictEqual(found.order.ref, 'ST1-20261224-0001');
  assert.strictEqual(till.receiptUrl('chat1', 'tok123'), 'https://til.example/r/tok123');
  const st = await till.status('chat1');
  assert.strictEqual(st.configured, true);
  assert.strictEqual(st.ok, true);
  assert.strictEqual(st.url, 'https://til.example');

  // ---------- formatters ----------
  const fs1 = till.formatSummary(summary, '2026-12-24');
  assert.ok(fs1.includes('$120.50') && fs1.includes('Orders: *12*') && fs1.includes('$10.04') && fs1.includes('cash $80.00') && fs1.includes('2 Piece Chicken'));
  assert.ok(till.formatStock(low).includes('Chips') && till.formatStock(low).includes('reorder 8'));
  assert.ok(till.formatTurnover(turn, 'week').includes('$500.00') && till.formatTurnover(turn, 'week').includes('12.5%'));
  assert.ok(till.formatPnl(pnl, 'month').includes('Net profit: *$500.00*'));
  assert.ok(till.formatShifts(shifts).includes('1 open of 2') && till.formatShifts(shifts).includes('variance $1.50'));
  assert.ok(till.formatReceipt(found).includes('https://til.example/r/tok123'));

  // ---------- commands ----------
  replies.length = 0;
  await command.till.execute({}, {}, [], extra());
  assert.ok(/Ntando Till — 2026/.test(replies[0]), 'bare .till returns today summary: ' + replies[0]);
  replies.length = 0;
  await command.till.execute({}, {}, ['stock'], extra());
  assert.ok(replies[0].includes('Chips') && replies[0].includes('Low stock'));
  replies.length = 0;
  await command.till.execute({}, {}, ['sales', '2026-12-24'], extra());
  assert.ok(replies[0].includes('Gross: *$120.50*'));
  replies.length = 0;
  await command.till.execute({}, {}, ['turnover', 'week'], extra());
  assert.ok(replies[0].includes('Turnover — week'));
  replies.length = 0;
  await command.till.execute({}, {}, ['pnl'], extra());
  assert.ok(replies[0].includes('Profit & loss'));
  replies.length = 0;
  await command.till.execute({}, {}, ['shift'], extra());
  assert.ok(replies[0].includes('Shifts'));
  replies.length = 0;
  await command.till.execute({}, {}, ['receipt', 'ST1-20261224-0001'], extra());
  assert.ok(replies[0].includes('https://til.example/r/tok123'));
  // human dispatcher routes `.till`
  replies.length = 0;
  await command.execute({}, {}, ['till', 'stock'], extra());
  assert.ok(replies[0].includes('Chips'));
  // owner-only link/unlink
  replies.length = 0;
  await command.till.execute({}, {}, ['link', 'https://other.example', 'k2'], extra({ isOwner: false }));
  assert.ok(/Only the bot owner/.test(replies[0]));
  assert.strictEqual(till.getConfig('chat1').url, 'https://til.example', 'non-owner cannot relink');
  replies.length = 0;
  await command.till.execute({}, {}, ['unlink'], extra());
  assert.ok(/unlinked/i.test(replies[0]));
  assert.strictEqual(till.isConfigured('chat1'), false);

  // ---------- server endpoints ----------
  const srv = http.createServer(handle).listen(0);
  await new Promise((r) => srv.on('listening', r));
  const port = srv.address().port;
  const call = (method, p, body, headers = {}) => new Promise((ok) => {
    const r = http.request({ port, method, path: p, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => d += c); res.on('end', () => ok({ code: res.statusCode, body: d && d[0] === '{' ? JSON.parse(d) : d }));
    });
    r.end(body ? JSON.stringify(body) : undefined);
  });

  let r = await call('GET', '/api/till/status');
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.configured, false);
  assert.ok('ok' in r.body && 'url' in r.body && 'lastCheck' in r.body);

  r = await call('POST', '/api/till/link', { url: 'https://til.example', apiKey: 'til_key_123', chat: 'default' });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.ok, true);
  r = await call('GET', '/api/till/status');
  assert.strictEqual(r.body.configured, true);
  assert.strictEqual(r.body.url, 'https://til.example');
  assert.ok(r.body.lastCheck > 0);
  assert.strictEqual(r.body.ok, true);

  // alert auth: missing/wrong secret rejected
  r = await call('POST', '/api/till/alert', { type: 'daily-summary', text: 'hello', chatJid: '123@g.us' });
  assert.strictEqual(r.code, 401);
  r = await call('POST', '/api/till/alert', { type: 'daily-summary', text: 'hello', chatJid: '123@g.us' }, { 'x-till-secret': 'wrong' });
  assert.strictEqual(r.code, 401);
  // valid secret queues the alert
  r = await call('POST', '/api/till/alert', { type: 'daily-summary', text: 'Daily sales $120.50', chatJid: '123@g.us' }, { 'x-till-secret': 'test-secret' });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.ok, true);
  assert.strictEqual(r.body.queued, true);
  assert.strictEqual(r.body.alert.type, 'daily-summary');
  assert.strictEqual(r.body.alert.chatJid, '123@g.us');
  // bad type rejected
  r = await call('POST', '/api/till/alert', { type: 'nonsense', text: 'x' }, { 'x-till-secret': 'test-secret' });
  assert.strictEqual(r.code, 400);
  // queue readable and incrementally filterable
  r = await call('GET', '/api/till/alerts');
  assert.strictEqual(r.code, 200);
  assert.ok(r.body.alerts.length >= 1 && r.body.alerts[0].text.includes('Daily sales'));
  const firstId = r.body.alerts[0].id;
  r = await call('GET', '/api/till/alerts?after=' + encodeURIComponent(firstId));
  assert.strictEqual(r.body.alerts.length, 0);
  // command API
  r = await call('POST', '/api/command', { command: 'till', args: ['stock'], chat: 'default' });
  assert.strictEqual(r.code, 200);
  assert.ok(r.body.reply.includes('Chips'));

  srv.close();
  till._reset();
  console.log('till: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
