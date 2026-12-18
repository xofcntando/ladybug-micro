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
assert.strictEqual(h.presenceFor({ audio: {}, ptt: true }), null, 'no auditory presence: voice notes never show recording');

// watermark
const W = { watermark: 'AI\u{1FAC6}', markPos: 'top', markStyle: 'text', markFont: 'plain' };
const card = h.applyWatermark({ text: 'hi' }, { watermark: 'AI\u{1FAC6}', markStyle: 'badge' });
assert.strictEqual(card.text, 'hi');
assert.strictEqual(card.contextInfo.externalAdReply.title, 'AI\u{1FAC6}');
const card2 = h.applyWatermark({ text: 'hi', contextInfo: { externalAdReply: { title: 'Brand', body: 'x' } } }, { watermark: 'AI\u{1FAC6}', markStyle: 'badge' });
assert.strictEqual(card2.contextInfo.externalAdReply.title, 'AI\u{1FAC6}');
assert.strictEqual(card2.contextInfo.externalAdReply.body, 'Brand \u00b7 x');
assert.strictEqual(h.applyWatermark({ text: 'hi' }, W).text, 'AI\u{1FAC6}\nhi');
assert.strictEqual(h.applyWatermark({ text: 'hi' }, { ...W, markPos: 'bottom' }).text, 'hi\n\nAI\u{1FAC6}');
assert.strictEqual(h.applyWatermark({ text: 'AI\u{1FAC6}\nhi' }, W).text, 'AI\u{1FAC6}\nhi');
assert.strictEqual(h.applyWatermark({ caption: 'pic', image: {} }, W).caption, 'AI\u{1FAC6}\npic');
assert.deepStrictEqual(h.applyWatermark({ react: { text: 'x' } }, W), { react: { text: 'x' } });
assert.deepStrictEqual(h.applyWatermark({ text: 'hi' }, { watermark: '' }), { text: 'hi' });
// badge style: one card, thumbnail, no GitHub
{
  const cc = { watermark: 'AI\u{1FAC6}', markStyle: 'badge', link: 'https://microbug.ntando.bot.cd/' };
  const x = h.applyWatermark({ text: 'a' }, cc).contextInfo.externalAdReply;
  assert.strictEqual(x.title, 'AI\u{1FAC6}'); assert.ok(x.thumbnail.length > 500); assert.strictEqual(x.sourceUrl, cc.link);
  const gh = { text: 'a', contextInfo: { externalAdReply: { title: 'Ntandomods', body: 'Ladybug Mini', sourceUrl: 'https://github.com/x/y', mediaUrl: 'https://github.com/x/y' } } };
  const y = h.applyWatermark(gh, cc).contextInfo.externalAdReply;
  assert.strictEqual(y.title, 'AI\u{1FAC6}'); assert.strictEqual(y.body, 'Ntandomods \u00b7 Ladybug Mini');
  assert.ok(!/github/.test(JSON.stringify({ ...y, thumbnail: 0 })));
  assert.strictEqual(h.applyWatermark(h.applyWatermark(gh, cc), cc).contextInfo.externalAdReply.body, 'Ntandomods \u00b7 Ladybug Mini');
  assert.ok(!h.applyWatermark(gh, { watermark: '' }).contextInfo.externalAdReply.sourceUrl); // scrubbed even when off
  assert.ok(!h.applyWatermark({ text: 'a' }, { ...cc, link: '' }).contextInfo.externalAdReply.sourceUrl);
}
// fonts + edits
assert.strictEqual(h.styleText('AI x', 'smallcaps'), '\u1d00\u026a x');
assert.strictEqual(h.styleText('Ai', 'bold'), '\u{1D5D4}\u{1D5F6}');
assert.strictEqual(h.styleText('AI\u{1FAC6}', 'plain'), 'AI\u{1FAC6}');
{
  const E = { watermark: 'AI \u{1FAC6} LADYBUG', markFont: 'smallcaps', markStyle: 'badge', link: '' };
  const ed = h.applyWatermark({ text: 'Pong', edit: { id: '1' } }, E);
  assert.ok(ed.edit && !ed.contextInfo && ed.text.endsWith('\n\n> \u1d00\u026a \u{1FAC6} \u029f\u1d00\u1d05\u028f\u0299\u1d1c\u0262'));
  const ed2 = h.applyWatermark({ text: 'Pong\n> \ud83d\udc1e *Ladybug Mini* \u2022 Ntandomods', edit: { id: '1' } }, E);
  assert.ok(ed2.text.includes('Ntandomods\n> \u1d00\u026a'));
  assert.strictEqual(h.applyWatermark(ed, E), ed);
}
// every payload type
const C = { watermark: 'AI\u{1FAC6}', markStyle: 'badge' };
const T = { watermark: 'AI\u{1FAC6}', markStyle: 'text', markFont: 'plain', markPos: 'top' };
assert.ok(h.applyWatermark({ image: { url: 'x' } }, C).contextInfo.externalAdReply.title === 'AI\u{1FAC6}');
assert.ok(h.applyWatermark({ sticker: {} }, C).contextInfo);
assert.ok(h.applyWatermark({ audio: {}, ptt: true }, C).contextInfo);
assert.strictEqual(h.applyWatermark({ image: {} }, T).caption, 'AI\u{1FAC6}');
assert.strictEqual(h.applyWatermark({ sticker: {} }, T).caption, undefined);
assert.strictEqual(h.applyWatermark({ text: 'Menu', footer: 'x', buttons: [] }, C).footer, 'x \u00b7 AI\u{1FAC6}');
assert.strictEqual(h.applyWatermark({ text: 'Menu', sections: [] }, C).footer, 'AI\u{1FAC6}');
assert.strictEqual(h.applyWatermark(h.applyWatermark({ text: 'Menu', sections: [] }, C), C).footer, 'AI\u{1FAC6}');
assert.ok(!h.applyWatermark({ poll: {} }, C).contextInfo);
{ // markSocket covers raw sends from any code path
  const got = [];
  const raw = { sendMessage: async (j, c) => got.push(c) };
  h.save({ watermark: 'AI\u{1FAC6}', markStyle: 'text', markFont: 'plain', markPos: 'top', enabled: true });
  h.markSocket(raw); h.markSocket(raw);
  raw.sendMessage('1@s.whatsapp.net', { text: 'welcome' });
  raw.sendMessage('status@broadcast', { text: 'skip' });
  assert.strictEqual(got[0].text, 'AI\u{1FAC6}\nwelcome');
  assert.strictEqual(got[1].text, 'skip');
  h._reset();
}
// new features
h._reset();
assert.strictEqual(h.isDuplicate('abc'), false);
assert.strictEqual(h.isDuplicate('abc'), true);
for (let i = 0; i < 6; i++) assert.strictEqual(h.overLimit('u', 6), false);
assert.strictEqual(h.overLimit('u', 6), true);
assert.strictEqual(h.overLimit('o', 0), false);
const at = (hh, mm) => { const d = new Date(); d.setHours(hh, mm, 0, 0); return d; };
assert.strictEqual(h.inQuiet({ from: '23:00', to: '06:00' }, at(2, 0)), true);
assert.strictEqual(h.inQuiet({ from: '23:00', to: '06:00' }, at(12, 0)), false);
assert.strictEqual(h.inQuiet(null), false);
h._reset();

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

  // duplicates are dropped, owner exempt from limiter
  h._reset(); h.save({ mode: 'fast', enabled: true, limit: 2 });
  const m = (id) => ({ key: { remoteJid: '3@s.whatsapp.net', fromMe: false, id } });
  assert.strictEqual(h.onIncoming(sock, m('d1'), { sender: 's' }), true);
  assert.strictEqual(h.onIncoming(sock, m('d1'), { sender: 's' }), false);
  assert.strictEqual(h.onIncoming(sock, m('d2'), { sender: 's' }), true);
  assert.strictEqual(h.onIncoming(sock, m('d3'), { sender: 's' }), false);
  assert.strictEqual(h.onIncoming(sock, m('d4'), { sender: 's', isOwner: true }), true);
  assert.ok(h.getStats().duplicates >= 1 && h.getStats().limited >= 1);

  // watermark lands on the wire
  sent.length = 0;
  h.save({ watermark: 'AI\u{1FAC6}', markPos: 'top', markStyle: 'text', markFont: 'plain', limit: 0 });
  await hs.sendMessage('9@s.whatsapp.net', { text: 'ping' });
  assert.strictEqual(sent[0].text, 'AI\u{1FAC6}\nping');

  // kill switch
  process.env.LADYBUG_HUMANIZE = '0';
  assert.strictEqual(h.isEnabled(), false);
  assert.ok(pres.includes('composing') && pres.includes('paused'));
  h._reset();
  require('fs').rmSync(require('path').join(__dirname, '../data/humanize.json'), { force: true });
  console.log('humanize: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
