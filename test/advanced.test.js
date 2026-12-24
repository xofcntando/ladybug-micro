const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-adv-'));
process.env.MICRO_DATA_DIR = dir;
const h = require('../src/humanize');
h._reset();

// ---- watermark v2: fonts ----
assert.strictEqual(h.styleText('AI', 'fullwidth'), '\uff21\uff29');
assert.strictEqual(h.styleText('ab', 'circled'), '\u24d0\u24d1');
assert.strictEqual(h.styleText('AB', 'double'), String.fromCodePoint(0x1d538, 0x1d539));
assert.strictEqual(h.styleText('C', 'double'), '\u2102', 'double-struck C uses the BMP hole');
assert.strictEqual(h.styleText('a', 'serif'), String.fromCodePoint(0x1d41a));
assert.strictEqual(h.styleText('AI', 'plain'), 'AI');

// ---- frames ----
assert.strictEqual(h.frameMark('TAG', 'pill'), '\u2590 TAG \u258c');
assert.strictEqual(h.frameMark('TAG', 'line'), '\u2500\u2500 TAG \u2500\u2500');
assert.strictEqual(h.frameMark('TAG', 'brackets'), '\u300c TAG \u300d');
const box = h.frameMark('TAG', 'box');
assert.ok(box.startsWith('\u256d\u2500') && box.includes('\u2502 TAG \u2502') && box.endsWith('\u256f'));
assert.strictEqual(h.frameMark('TAG', 'none'), 'TAG');

// ---- renderMark: frame + clock + invisible fingerprint ----
{
  const cfg = { watermark: 'AI \u{1FAC6} LADYBUG', markFont: 'plain', markFrame: 'box', markTime: true, markInvisible: true, salt: 'abc123' };
  const m = h.renderMark(cfg);
  assert.ok(m.display.includes('\u2502 AI \u{1FAC6} LADYBUG \u00b7 '), 'frame + clock in the display tag');
  assert.strictEqual(m.core, 'AI \u{1FAC6} LADYBUG');
  assert.ok(m.display.length > m.core.length + 20, 'invisible fingerprint appended');
  assert.strictEqual(h.stripZW(m.display).includes(m.core), true);
  assert.strictEqual(h.fingerprint(cfg), h.fingerprint(cfg), 'fingerprint is stable');
  assert.notStrictEqual(h.fingerprint(cfg), h.fingerprint({ ...cfg, salt: 'other' }), 'per-install');
  assert.strictEqual(h.stripZW(h.fingerprint(cfg)), '', 'fingerprint is invisible');
}

// ---- applyWatermark stays idempotent with the upgraded tag ----
{
  const cfg = { watermark: 'AI \u{1FAC6} LADYBUG', markFont: 'smallcaps', markStyle: 'text', markPos: 'top', markFrame: 'box', markTime: true, markInvisible: true, salt: 's' };
  const once = h.applyWatermark({ text: 'hello there' }, cfg);
  assert.ok(once.text.includes('hello there'));
  assert.ok(once.text.startsWith('\u256d'), 'boxed header');
  const twice = h.applyWatermark(once, cfg);
  assert.strictEqual(twice.text, once.text, 'never double-marked');
  const bottom = h.applyWatermark({ text: 'hello' }, { ...cfg, markPos: 'bottom' });
  assert.ok(bottom.text.startsWith('hello\n\n'));
  assert.strictEqual(h.applyWatermark(bottom, { ...cfg, markPos: 'bottom' }).text, bottom.text);
  // badge style never creates an externalAdReply card; it falls back to a plain text tag
  const badge = { watermark: 'AI \u{1FAC6} LADYBUG', markStyle: 'badge', markTime: true, markSub: 'Ladybug Mini \u00b7 Test' };
  const b1 = h.applyWatermark({ text: 'hi' }, badge);
  assert.strictEqual(b1.contextInfo, undefined);
  assert.ok(b1.text.includes('AI \u{1FAC6} LADYBUG') && b1.text.includes('hi'));
  assert.strictEqual(h.applyWatermark(b1, badge).text, b1.text, 'never double-marked');
}

// ---- burst splitting ----
{
  const cfg = { split: true, splitMin: 120, splitMax: 3 };
  assert.strictEqual(h.splitText({ text: 'short' }, cfg), null, 'short text is not split');
  const long = 'This is the first sentence that is fairly long and descriptive. ' +
    'Here is a second sentence that keeps going for a while so the reply is big. ' +
    'And a third one to make sure the splitter has enough material to work with.';
  const parts = h.splitText({ text: long }, cfg);
  assert.ok(Array.isArray(parts) && parts.length >= 2 && parts.length <= 3, 'split into 2-3 bursts');
  assert.strictEqual(parts.join(' ').replace(/\s+/g, ' ').trim(), long.replace(/\s+/g, ' ').trim(), 'no text lost');
  assert.strictEqual(h.splitText({ text: long, edit: { id: '1' } }, cfg), null, 'edits are never split');
  assert.strictEqual(h.splitText({ text: long, image: {} }, cfg), null, 'media is never split');
  assert.strictEqual(h.splitText({ text: long, __noSplit: true }, cfg), null, '__noSplit is never split');
  assert.strictEqual(h.splitText({ text: long }, { ...cfg, split: false }), null, 'off by default');
}

// ---- VIP fast lane + warm-up ramp + per-chat limit ----
{
  h._reset();
  h.save({ mode: 'natural', quiet: { from: '00:00', to: '23:59' }, vip: ['263771234567'] });
  assert.strictEqual(h.isVip('263771234567@s.whatsapp.net'), true);
  assert.strictEqual(h.isVip('263779999999@s.whatsapp.net'), false);
  assert.strictEqual(h.effectiveMode(h.settings(), '263771234567@s.whatsapp.net'), 'fast', 'VIP skips quiet hours');
  assert.strictEqual(h.effectiveMode(h.settings(), '263779999999@s.whatsapp.net'), 'natural');

  h._reset();
  h.save({ limit: 10, warmup: true, bornAt: Date.now() });
  assert.strictEqual(h.rampLimit(), 3, 'first 24 h: 3');
  h.save({ bornAt: Date.now() - 48 * 3600 * 1000 });
  assert.strictEqual(h.rampLimit(), 5, '24-72 h: 5');
  h.save({ bornAt: Date.now() - 96 * 3600 * 1000 });
  assert.strictEqual(h.rampLimit(), 10, 'after 72 h: full limit');
  h.save({ warmup: false });
  assert.strictEqual(h.rampLimit(), 10, 'warm-up off = normal limit');

  h._reset();
  assert.strictEqual(h.chatWait('1@s.whatsapp.net', 0), 0, 'limit 0 = off');
}

(async () => {
  const sent = [], pres = [];
  const sock = {
    sendMessage: async (j, c) => { sent.push(c); return { ok: 1 }; },
    sendPresenceUpdate: async (t) => { pres.push(t); },
    readMessages: async () => {},
  };
  const hs = h.humanizeSocket(sock);

  // ---- burst split on the wire: one tag, several bubbles ----
  h._reset();
  h.save({ mode: 'fast', enabled: true, limit: 0, split: true, splitMin: 100, splitMax: 3,
    watermark: 'AI \u{1FAC6}', markStyle: 'text', markFont: 'plain', markPos: 'top', markFrame: 'none', markTime: false, markInvisible: false, think: false });
  const long = 'First sentence is here and it is long enough to matter. ' +
    'Second sentence follows and keeps the reply going for a while. ' +
    'Third sentence closes the message so we have three bursts in total.';
  sent.length = 0;
  await hs.sendMessage('7@s.whatsapp.net', { text: long });
  assert.ok(sent.length >= 2 && sent.length <= 3, 'sent as bursts, got ' + sent.length);
  assert.strictEqual((sent[0].text.match(/AI \u{1FAC6}/gu) || []).length, 1, 'tag on the first burst');
  assert.ok(!sent[1].text.includes('AI \u{1FAC6}'), 'no tag on the follow-up bursts');
  assert.ok(h.getStats().bursts >= 1, 'burst counted');
  assert.ok(sent.map((c) => c.text).join(' ').replace(/\s+/g, ' ').includes('Third sentence'), 'nothing lost');

  // ---- thinking pause: composing -> paused -> composing -> paused ----
  h._reset();
  h.save({ mode: 'natural', enabled: true, limit: 0, typing: true, read: false, think: true, split: false,
    watermark: 'AI \u{1FAC6}', markStyle: 'text', markFont: 'plain', markFrame: 'none', markTime: false, markInvisible: false });
  pres.length = 0;
  await hs.sendMessage('8@s.whatsapp.net', { text: 'x'.repeat(40) });
  const seq = pres.join(',');
  assert.ok(/composing,paused,composing/.test(seq), 'thinking pause in the presence stream: ' + seq);
  assert.ok(seq.endsWith('paused'), 'ends paused');

  // ---- per-chat limit waits instead of dropping ----
  h._reset();
  h.save({ mode: 'fast', enabled: true, limit: 0, typing: true, read: false, chatLimit: 2, split: false, think: false,
    watermark: 'AI \u{1FAC6}', markStyle: 'text', markFont: 'plain', markFrame: 'none', markTime: false, markInvisible: false });
  h.noteOut('9@s.whatsapp.net');
  h.noteOut('9@s.whatsapp.net');
  const w = h.chatWait('9@s.whatsapp.net', 2);
  assert.ok(w > 1000, 'third message waits for the window, got ' + w);

  // ---- command: mark preview renders the upgraded tag ----
  const cmd = require('../src/command');
  const replies = [];
  const extra = { reply: (t) => { replies.push(t); return t; } };
  await cmd.execute(sock, {}, ['mark', 'frame', 'pill'], extra);
  await cmd.execute(sock, {}, ['mark', 'preview'], extra);
  assert.ok(replies[replies.length - 1].includes('\u2590'), 'preview shows the pill frame');
  assert.ok(replies[replies.length - 1].includes('Watermark preview'));

  // ---- command: vip add / list / del ----
  h._reset();
  replies.length = 0;
  await cmd.execute(sock, {}, ['vip', 'add', '263771234567'], extra);
  assert.deepStrictEqual(h.settings().vip, ['263771234567']);
  await cmd.execute(sock, {}, ['vip', 'list'], extra);
  assert.ok(replies[replies.length - 1].includes('263771234567'));
  await cmd.execute(sock, {}, ['vip', 'del', '263771234567'], extra);
  assert.deepStrictEqual(h.settings().vip, []);

  console.log('advanced: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
