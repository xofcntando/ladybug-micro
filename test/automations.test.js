process.env.MICRO_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/auto-');
const assert = require('assert');
const http = require('http');
const h = require('../src/humanize');
const plus = require('../src/plus');
const au = require('../src/automations');
const wh = require('../src/webhooks');

(async () => {
  h._reset();
  // add / validate rules
  assert.strictEqual(au.add({ at: '25:00', action: { type: 'pause' } }).ok, false);
  assert.strictEqual(au.add({ at: '22:00', action: { type: 'nope' } }).ok, false);
  assert.strictEqual(au.add({ at: '22:00', action: { type: 'preset', value: 'weird' } }).ok, false);
  const r1 = au.add({ name: 'Night pause', at: '22:00', days: [1, 2, 3, 4, 5], action: { type: 'pause', minutes: 480 } });
  assert.ok(r1.ok && r1.rule.id);
  const r2 = au.add({ at: '09:00', action: { type: 'mode', value: 'natural' } });
  assert.ok(r2.ok);
  const r3 = au.add({ at: '09:05', action: { type: 'chatMode', chat: '263771234567', value: 'off' } });
  assert.ok(r3.ok);
  assert.strictEqual(au.load().length, 3);

  // due matching: only the right day and minute
  const rule = r1.rule;
  const mon2200 = new Date(2026, 11, 21, 22, 0); // Monday 21 Dec 2026 22:00
  assert.strictEqual(au.due(rule, mon2200), true);
  assert.strictEqual(au.due(rule, mon2200), false, 'runs once per day');
  const sat2200 = new Date(2026, 11, 19, 22, 0);
  assert.strictEqual(au.due(rule, sat2200), false, 'Saturday not in days');

  // tick applies the action
  h._reset();
  au.remove(r1.rule.id);
  const r4 = au.add({ at: '07:30', days: [6], action: { type: 'pause', minutes: 45 } });
  const fired = au.tick(new Date(2026, 11, 19, 7, 30));
  assert.ok(fired.some((x) => x.id === r4.rule.id));
  assert.strictEqual(plus.isPaused(), true);
  plus.resume();

  // tick with no matching rule does nothing
  assert.strictEqual(au.tick(new Date(2026, 11, 19, 3, 0)).length, 0);

  // delete + toggle
  assert.ok(au.setEnabled(r2.rule.id, false).ok);
  assert.strictEqual(au.load().find((x) => x.id === r2.rule.id).enabled, false);
  assert.ok(au.remove(r2.rule.id).ok);
  assert.strictEqual(au.remove('missing').ok, false);

  // webhooks: add validates, sign is HMAC-SHA256
  assert.strictEqual(wh.add({ url: 'ftp://x' }).ok, false);
  const got = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => body += c);
    req.on('end', () => { got.push({ headers: req.headers, body }); res.writeHead(200); res.end('ok'); });
  }).listen(0);
  await new Promise((r) => srv.on('listening', r));
  const port = srv.address().port;
  const add = wh.add({ url: `http://127.0.0.1:${port}/hook`, events: ['pause', 'test'] });
  assert.ok(add.ok);
  assert.ok(add.webhook.secret.length >= 16);
  assert.ok(wh.list()[0].secret.startsWith('••••'), 'secret masked in list');

  const deliveries = await wh.emit('pause', { minutes: 5 }, { retries: 0 });
  assert.strictEqual(deliveries.length, 1);
  assert.ok(deliveries[0].ok);
  const received = got[0];
  assert.strictEqual(received.headers['x-micro-event'], 'pause');
  const payload = JSON.parse(received.body);
  assert.strictEqual(payload.event, 'pause');
  assert.strictEqual(payload.data.minutes, 5);
  assert.strictEqual(received.headers['x-micro-signature'], wh.sign(received.body, add.webhook.secret));

  // non-subscribed event is not delivered
  const none = await wh.emit('preset.change', {}, { retries: 0 });
  assert.strictEqual(none.length, 0);

  // test endpoint
  const t = await wh.test(add.webhook.id);
  assert.ok(t.ok && t.status === 200);

  // disabled webhook receives nothing
  wh.setEnabled(add.webhook.id, false);
  assert.strictEqual((await wh.emit('pause', {}, { retries: 0 })).length, 0);
  assert.ok(wh.remove(add.webhook.id).ok);
  srv.close();
  console.log('automations: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
