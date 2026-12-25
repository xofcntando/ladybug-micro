process.env.MICRO_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/report-');
const assert = require('assert');
const h = require('../src/humanize');
const rp = require('../src/report');

(async () => {
  rp._reset();
  // defaults: off, 08:00, Harare
  const d = rp.cfgOf({});
  assert.strictEqual(d.enabled, false);
  assert.strictEqual(d.hour, 8);
  assert.strictEqual(d.tz, 'Africa/Harare');
  assert.strictEqual(rp.cfgOf({ rpTz: 'Nope/Zone' }).tz, 'Africa/Harare', 'bad zone falls back');

  // counting
  const day = rp.parts(new Date(), 'Africa/Harare').day;
  rp.noteSend('111@s.whatsapp.net'); rp.noteSend('111@s.whatsapp.net'); rp.noteSend('222@s.whatsapp.net');
  rp.noteSend('333@s.whatsapp.net', false);
  rp.noteSend('status@broadcast'); rp.noteSend('x@newsletter');
  rp.noteCommand('.menu'); rp.noteCommand('menu'); rp.noteCommand('ping'); rp.noteError();
  const rec = rp._days()[day];
  assert.strictEqual(rec.sends, 3); assert.strictEqual(rec.failed, 1);
  assert.strictEqual(rec.chats.length, 2, 'distinct chats');
  assert.ok(!JSON.stringify(rec).includes('111@'), 'no phone numbers stored');
  assert.strictEqual(rec.top.menu, 2); assert.strictEqual(rec.commands, 3); assert.strictEqual(rec.errors, 1);

  // report text
  const txt = rp.build({}, day);
  assert.ok(/Messages sent: \*3\*/.test(txt) && /Chats reached: \*2\*/.test(txt) && /\.menu \u00d72/.test(txt));
  assert.ok(/Ban risk: \*Low\*/.test(txt));

  // risk escalates
  const big = rp.blank(); big.sends = 1600; big.chats = Array.from({ length: 70 }, (_, i) => 'c' + i);
  const r = rp.risk(big, {});
  assert.strictEqual(r.level, 'High'); assert.ok(r.why.length >= 2);
  const failing = rp.blank(); failing.sends = 20; failing.failed = 10;
  assert.notStrictEqual(rp.risk(failing, {}).level, 'Low');

  // scheduling: off sends nothing, on sends once per day, after the hour only
  const sent = [];
  const sock = { user: { id: '263700000000:7@s.whatsapp.net' } };
  const send = async (to, content) => { sent.push({ to, content }); };
  h.save({ rpEnabled: false });
  assert.strictEqual(await rp.maybeSend(sock, send), false);
  const now = rp.parts(new Date(), 'Africa/Harare');
  h.save({ rpEnabled: true, rpHour: 23, rpMinute: 59, rpLastDay: '' });
  if (now.hour * 60 + now.minute < 23 * 60 + 59) assert.strictEqual(await rp.maybeSend(sock, send), false, 'not before the set time');
  h.save({ rpEnabled: true, rpHour: 0, rpMinute: 0, rpLastDay: '' });
  assert.strictEqual(await rp.maybeSend(sock, send), true);
  assert.strictEqual(sent[0].to, '263700000000@s.whatsapp.net', 'goes to the bot own chat, device suffix removed');
  assert.ok(sent[0].content.text.includes('Ladybug daily report'));
  assert.strictEqual(await rp.maybeSend(sock, send), false, 'only once per day');

  // install counts sends and never changes them
  const calls = [];
  const s2 = { user: { id: '1:2@s.whatsapp.net' }, sendMessage: async (j, c) => { calls.push(j); return { ok: 1 }; } };
  rp.install(s2); rp.install(s2);
  assert.deepStrictEqual(await s2.sendMessage('9@s.whatsapp.net', { text: 'x' }), { ok: 1 });
  assert.strictEqual(calls.length, 1, 'installing twice does not double-send');
  rp.flush();
  console.log('report: all tests passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
