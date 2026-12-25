process.env.MICRO_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/pm-');
const assert = require('assert');
const h = require('../src/humanize');
const pm = require('../src/premiummark');
const chip = require('../src/chip');

(async () => {
  h._reset();
  assert.ok(pm.THEMES.premium && pm.THEMES.luxury && pm.THEMES.bank);
  assert.ok(pm.FONTS.includes('script') && pm.FONTS.includes('bubble'));
  assert.ok(pm.FRAMES.includes('double') && pm.FRAMES.includes('star'));

  // theme preset render
  const cfg = { ...h.settings(), ...pm.theme('premium'), watermark: 'AI LADYBUG MINI' };
  const r = pm.render(cfg);
  assert.ok(r.display.includes('AI LADYBUG MINI') || r.display.includes('𝐀𝐈 𝐋𝐀𝐃𝐘𝐁𝐔𝐆 𝐌𝐈𝐍𝐈'), r.display);
  assert.ok(r.title.includes('🪶') && r.title.includes('𝐋𝐀𝐃𝐘𝐁𝐔𝐆'));
  assert.ok(!r.title.includes('*'), 'title plain');
  assert.strictEqual(r.tagline, 'Premium AI · Verified');
  assert.ok(r.signature.includes('Ladybug Mini'));
  assert.ok(r.display.startsWith('✦') && r.display.endsWith('✦'));

  // fonts map every letter correctly
  assert.strictEqual(pm.style('ABC', 'bold'), '𝐀𝐁𝐂');
  assert.strictEqual(pm.style('abc', 'script'), '𝒶𝒷𝒸');
  assert.strictEqual(pm.style('AB', 'fraktur'), '𝔄𝔅');

  // card badge: title plain, body tagline+time, signature appended to text
  const cardOut = pm.apply({ text: 'Hello there' }, cfg);
  const ad = cardOut.contextInfo.externalAdReply;
  assert.ok(ad.title.includes('𝐋𝐀𝐃𝐘𝐁𝐔𝐆'));
  assert.ok(!ad.title.includes('*'), 'card title has no markdown');
  assert.ok(ad.body.includes('Premium AI') && ad.body.includes('Verified'));
  assert.ok(ad.thumbnail && ad.thumbnail.length > 100);
  assert.ok(cardOut.text.endsWith(r.signature));
  assert.ok(cardOut.text.startsWith('Hello there'));

  // text badge: header + divider + body + signature
  const textCfg = { ...cfg, pmBadge: 'text' };
  const textOut = pm.apply({ text: 'Body text' }, textCfg);
  assert.ok(textOut.text.includes('Body text'));
  assert.ok(textOut.text.includes('✦'));
  assert.ok(textOut.text.indexOf('Body text') < textOut.text.indexOf(r.signature));

  // idempotent: applying twice does not double the mark
  const once = pm.apply({ text: 'Body text' }, textCfg);
  const twice = pm.apply(once, textCfg);
  assert.strictEqual((twice.text.match(/Sent by Ladybug Mini/g) || []).length, 1);

  // replaces core watermark when both enabled
  const coreCfg = { ...h.settings(), watermark: 'AI LADYBUG MINI', markStyle: 'text' };
  const withCore = h.applyWatermark({ text: 'Reply body' }, coreCfg);
  const replaced = pm.apply(withCore, { ...coreCfg, ...pm.theme('minimal') });
  assert.strictEqual((replaced.text.match(/LADYBUG/gi) || []).length, 1);

  // disabled -> untouched
  const plain = { text: 'x' };
  assert.strictEqual(pm.apply(plain, { ...cfg, pmEnabled: false }), plain);

  // never marks reactions/polls/edits get quote footer
  assert.deepStrictEqual(pm.apply({ react: { text: 'x', key: {} } }, cfg), { react: { text: 'x', key: {} } });
  const edit = pm.apply({ text: 'edited', edit: { remoteJid: 'a', id: '1' } }, textCfg);
  assert.ok(edit.text.includes('> '));

  // buttons get footer
  const btn = pm.apply({ text: 'Choose', buttons: [{ text: 'A' }] }, cfg);
  assert.ok(btn.footer.includes('𝐀𝐈') || btn.footer.includes('✦'));

  // save theme into settings and render from h.load()
  h.save(pm.theme('luxury'));
  assert.strictEqual(h.settings().pmEnabled, true);
  assert.strictEqual(h.settings().pmTheme, 'luxury');
  assert.ok(pm.render(h.load()).display.includes('✨'));

  // wrap: socket receives premium watermark
  const sent = [];
  const sock = { sendMessage: async (j, c) => { sent.push(c); return { key: { id: '1' } }; } };
  const wrapped = pm.wrap(sock);
  await wrapped.sendMessage('a@s.whatsapp.net', { text: 'hello' });
  assert.ok(sent[0].contextInfo && sent[0].contextInfo.externalAdReply);

  // chip integrates premium mark (Baileys-style socket)
  h._reset();
  const out = [];
  const fakeSock = { sendPresenceUpdate: async () => {}, readMessages: async () => {}, sendMessage: async (j, content) => { out.push(content); return { key: { id: 'k' } }; } };
  const c = chip(fakeSock, { profile: 'advanced' });
  h.save(pm.theme('premium'));
  await c.sendMessage('a@s.whatsapp.net', { text: 'hi' });
  assert.ok(out[0].contextInfo && out[0].contextInfo.externalAdReply && out[0].contextInfo.externalAdReply.title.includes('🪶'));
  console.log('premiummark: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });

// ---- tail: a tiny one-line tag as the last line, so WhatsApp's own time sits beside it
{
  const t = pm.theme('tail');
  const a = pm.apply({ text: 'Hello' }, t, '1@s.whatsapp.net');
  assert.ok(/^Hello\n\S+ \S+ \S+$/.test(a.text) || a.text.startsWith('Hello\n'), 'tail is the last line');
  assert.ok(!a.contextInfo, 'tail never adds a card');
  assert.strictEqual(pm.apply(a, t, '1@s.whatsapp.net').text, a.text, 'tail is idempotent');
  assert.ok(pm.apply({ text: 'x' }, pm.theme('tail', { pmTail: 'Ntandomods' }), '1@s.whatsapp.net').text.endsWith('\nNtandomods'));
}
console.log('tail ok');
