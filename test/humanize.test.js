const assert = require('assert');
const h = require('../src/humanize');
h._reset();
process.env.LADYBUG_HUMANIZE = '1';

// pacing math
assert.strictEqual(h.typingTarget('hi', 'fast', 1), 250);
assert.strictEqual(h.typingTarget('x'.repeat(5000), 'fast', 1), 1200);
assert.strictEqual(h.typingTarget('x'.repeat(5000), 'natural', 1), 6000);
assert.strictEqual(h.presenceFor({ react: {} }), null);
assert.strictEqual(h.presenceFor({ text: 'a' }), 'composing');
assert.strictEqual(h.presenceFor({ audio: {}, ptt: true }), 'recording');

(async () => {
  const sent = [], pres = [];
  const sock = {
    sendMessage: async (j, c) => { sent.push(c); return { ok: 1 }; },
    sendPresenceUpdate: async (t) => { pres.push(t); },
    readMessages: async () => {},
  };
  h.save({ mode: 'fast', enabled: true });
  const hs = h.humanizeSocket(sock);
  assert.strictEqual(h.humanizeSocket(sock), hs);

  // slow command: typing time already spent -> no extra delay beyond burst gap
  h.onIncoming(sock, { key: { remoteJid: '1@s.whatsapp.net', fromMe: false, id: 'a' } });
  await new Promise((r) => setTimeout(r, 1300));
  let t = Date.now();
  await hs.sendMessage('1@s.whatsapp.net', { text: 'hello' });
  assert.ok(Date.now() - t < 100, 'slow command must not be delayed');

  // fast command: delayed only up to the cap
  h.onIncoming(sock, { key: { remoteJid: '2@s.whatsapp.net', fromMe: false, id: 'b' } });
  t = Date.now();
  await hs.sendMessage('2@s.whatsapp.net', { text: 'x'.repeat(2000) });
  const d = Date.now() - t;
  assert.ok(d >= 900 && d < 1500, 'capped near 1.2s, got ' + d);

  // reactions and system jids pass straight through
  t = Date.now();
  await hs.sendMessage('2@s.whatsapp.net', { react: { text: '✅' } });
  await hs.sendMessage('status@broadcast', { text: 'x' });
  assert.ok(Date.now() - t < 50);

  // kill switch
  process.env.LADYBUG_HUMANIZE = '0';
  assert.strictEqual(h.isEnabled(), false);
  assert.ok(pres.includes('composing') && pres.includes('paused'));
  h._reset();
  require('fs').rmSync(require('path').join(__dirname, '../data/humanize.json'), { force: true });
  console.log('humanize: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
