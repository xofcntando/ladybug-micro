process.env.MICRO_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/plus-');
const assert = require('assert');
const h = require('../src/humanize');
const plus = require('../src/plus');
const chip = require('../src/chip');

(async () => {
  h._reset();
  // pause / resume
  assert.strictEqual(plus.isPaused(), false);
  const r = plus.pause(30);
  assert.strictEqual(r.minutes, 30);
  assert.strictEqual(plus.isPaused(), true);
  plus.resume();
  assert.strictEqual(plus.isPaused(), false);

  // pause bypasses pacing (sends immediately, still watermarked)
  h.save({ watermark: 'AI \u{1FAC6}', markStyle: 'text', markFont: 'plain', markPos: 'top' });
  const rawCalls = [];
  const raw = { sendMessage: async (jid, c) => { rawCalls.push(c); return { key: { id: '1' } }; } };
  const paced = h.humanizeSocket(raw);
  const wrapped = plus.wrap(paced, raw);
  plus.pause(5);
  const t0 = Date.now();
  await wrapped.sendMessage('a@s.whatsapp.net', { text: 'hello there' });
  assert.ok(Date.now() - t0 < 150, 'paused send is immediate');
  assert.ok(rawCalls.length === 1 && rawCalls[0].text.includes(h.renderMark(h.load()).core) && !rawCalls[0].contextInfo, 'plain text watermark still applied while paused');
  plus.resume();

  // per-chat override: off skips pacing, fast/natural/reset
  let res = plus.chatSet('263771234567', 'off');
  assert.ok(res.ok);
  assert.strictEqual(plus.chatOverride('263771234567@s.whatsapp.net'), 'off');
  assert.strictEqual(plus.chatSet('263771234567', 'slow').ok, false);
  res = plus.chatSet('263771234567', 'fast');
  assert.strictEqual(plus.chatOverride('263771234567@s.whatsapp.net'), 'fast');
  assert.strictEqual(plus.chatList().length, 1);
  plus.chatSet('263771234567', 'reset');
  assert.strictEqual(plus.chatList().length, 0);

  // doctor reports warnings and info
  const d = plus.doctor();
  assert.ok(typeof d.ok === 'boolean' && Array.isArray(d.warnings));
  assert.strictEqual(d.info.paused, false);
  assert.ok(d.info.preset);

  // export/import round-trip; salt never exported
  plus.pause(10);
  const exp = plus.exportSettings();
  assert.ok(exp.settings && !('salt' in exp.settings), 'salt stripped');
  assert.strictEqual(exp.settings.pausedUntil > Date.now(), true);
  const imp = plus.importSettings(exp);
  assert.ok(imp.ok);
  plus.resume();
  const bad = plus.importSettings('not json');
  assert.strictEqual(bad.ok, false);

  // chip exposes plus controls
  h._reset();
  const c = chip({ sendMessage: async () => ({ key: { id: 'k' } }) }, { profile: 'advanced' });
  assert.strictEqual(c.chip.plus.isPaused(), false);
  c.chip.plus.pause(5);
  assert.strictEqual(plus.isPaused(), true);
  c.chip.plus.resume();
  assert.ok(c.chip.plus.doctor().info);
  console.log('plus: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
