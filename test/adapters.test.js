const assert = require('assert');
const h = require('../src/humanize');
const { wrap, detect } = require('../src/adapters');
h._reset(); h.save({ mode: 'fast', enabled: true, limit: 0, markStyle: 'text', markFont: 'plain', watermark: 'AI\u{1FAC6}' });
assert.strictEqual(h.presenceFor({ sticker: {} }), 'composing');
assert.ok(h.typingTarget('你好'.repeat(20), 'natural', 1) > h.typingTarget('ab'.repeat(20), 'natural', 1));
(async () => {
  // whatsapp-web.js style
  const calls = [];
  const chat = { sendStateTyping: async () => calls.push('typing'), clearState: async () => calls.push('clear'), sendSeen: async () => calls.push('seen') };
  const wweb = { getChatById: async () => chat, sendMessage: async (j, b) => { calls.push('send:' + b); return 1; } };
  assert.strictEqual(detect(wweb), 'wwebjs');
  const w = wrap(wweb);
  w.micro.onIncoming({ from: 'a@c.us', fromMe: false, id: { _serialized: 'm1' } });
  await w.sendMessage('a@c.us', 'hello');
  assert.ok(calls.includes('typing') && calls.includes('send:AI\u{1FAC6}\nhello'));
  // generic
  const out = [];
  const g = wrap({}, 'generic', { sendText: async (j, t) => out.push(t), setTyping: () => {} });
  await g.send('x', 'yo');
  assert.deepStrictEqual(out, ['AI\u{1FAC6}\nyo']);
  console.log('adapters: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
