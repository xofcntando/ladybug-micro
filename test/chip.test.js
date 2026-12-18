process.env.MICRO_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/chip-');
const assert = require('assert');
const h = require('../src/humanize');
const chip = require('../src/chip');
const index = require('../src/index');
assert.strictEqual(index.chip, chip);
assert.strictEqual(chip.profileOf('regulated').key, 'bank');
assert.strictEqual(chip.profileOf('personal').key, 'student');
assert.throws(() => chip.profileOf('nope'), /unknown profile/);

(async () => {
  h._reset();
  // generic adapter, student profile: daily cap + spintax
  const out = [];
  const c = chip({}, { profile: 'student', adapter: 'generic', guard: { dailyCap: 2, minGapMs: 0 },
    generic: { sendText: async (j, t) => out.push(t), setTyping: () => {} } });
  assert.strictEqual(h.settings().preset, 'personal');
  await c.send('a', '{Hi|Hi} there');
  assert.ok(out[0].endsWith('Hi there'), out[0]);
  await c.send('b', 'two');
  await assert.rejects(() => c.send('c', 'three'), (e) => e.code === 'DAILY_CAP');
  assert.strictEqual(c.chip.doctor().info.guard.sentToday, 2);

  // bank: locks and no spintax
  h._reset();
  const out2 = [];
  const b = chip({}, { profile: 'bank', adapter: 'generic', generic: { sendText: async (j, t) => out2.push(t), setTyping: () => {} } });
  assert.strictEqual(h.settings().preset, 'regulated');
  await b.send('x', '{A|B} c');
  assert.ok(out2[0].includes('{A|B} c'), 'bank profile must not vary text');
  assert.ok(out2[0].includes('Automated assistant'), 'AI disclosure present');
  assert.ok(h.save({ enabled: false }).blocked.length, 'lock holds'); assert.strictEqual(h.settings().enabled, true);
  const d = b.chip.doctor();
  assert.ok(d.warnings.some((w) => /official WhatsApp Business Platform/.test(w)));

  // failures: circuit opens, sends are delayed not dropped
  h._reset();
  let n = 0;
  const f = chip({}, { profile: 'advanced', adapter: 'generic', guard: { failLimit: 2, cooldownMs: 50 },
    generic: { sendText: async () => { if (n++ < 2) throw new Error('boom'); return 1; }, setTyping: () => {} } });
  await assert.rejects(() => f.send('a', 'x')); await assert.rejects(() => f.send('a', 'x'));
  assert.ok(f.chip.guard.stats().circuitOpen);
  const t0 = Date.now(); await f.send('a', 'y'); assert.ok(Date.now() - t0 >= 30);

  // profile switch
  assert.strictEqual(f.chip.switch('business'), 'business');
  assert.strictEqual(h.settings().preset, 'business');

  // baileys-style
  h._reset();
  const calls = [];
  const sock = { sendPresenceUpdate: async () => {}, readMessages: async () => {}, sendMessage: async (j, c) => { calls.push(c); return 1; } };
  const s = chip(sock, { profile: 'business' });
  assert.strictEqual(s.chip.doctor().info.adapter, 'baileys');
  await s.sendMessage('a@s.whatsapp.net', { text: 'hello' });
  assert.strictEqual(calls.length, 1);
  // unlimited + foreign bot (only sendMessage)
  h._reset();
  const seen = [];
  const u = chip({ sendMessage: async (j, t) => seen.push(t) }, { profile: 'unlimited' });
  await u.send('a', 'hi'); await u.send('a', 'hi again');
  assert.strictEqual(h.settings().limit, 0); assert.strictEqual(h.settings().chatLimit, 0);
  assert.strictEqual(u.chip.guard.dailyCap, 0);
  assert.strictEqual(seen.length, 2);
  assert.throws(() => chip({}, { profile: 'bank', unlimited: true, adapter: 'generic', generic: { sendText() {} } }), /not available on the bank/);
  console.log('chip: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
// .human chip command
(async () => {
  const cmd = require('../src/command');
  h._reset();
  const replies = [];
  const extra = { reply: async (t) => replies.push(t) };
  await cmd.execute({}, {}, ['chip', 'unlimited'], extra);
  assert.strictEqual(h.settings().limit, 0);
  await cmd.execute({}, {}, ['chip', 'bank'], extra);
  assert.strictEqual(h.settings().preset, 'regulated');
  assert.ok(h.settings().limit >= 1);
  await cmd.execute({}, {}, ['chip'], extra);
  assert.ok(/Chip profiles/.test(replies[replies.length - 1]));
  console.log('chip command: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
