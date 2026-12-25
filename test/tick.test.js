process.env.MICRO_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/tick-');
const assert = require('assert');
const pm = require('../src/premiummark');

const cfg = { ...pm.theme('luxury'), pmEnabled: true };
const out = pm.apply({ text: 'hello there, this is a longer reply line' }, cfg, '1@s.whatsapp.net');
const last = out.text.trimEnd().split('\n').pop().replace(/\u00a0/g, '');
assert.strictEqual(last, pm.cfgOf(cfg).pmTickText, 'tagged reply ends on the micro mark');
assert.ok(pm.width(out.text.trimEnd().split('\n').pop()) <= pm.cfgOf(cfg).pmMaxWidth, 'the mark is tiny so the clock fits beside it');
const again = pm.apply(out, { ...cfg, pmEvery: 0 }, '2@s.whatsapp.net');
assert.strictEqual(again.text.trimEnd().split('\n').filter((l) => l.replace(/\u00a0/g, '') === last).length, 1, 'never doubled');
assert.deepStrictEqual(pm.apply({ text: 'hi' }, { ...cfg, pmTick: false }, '3@s.whatsapp.net').text.includes(pm.cfgOf(cfg).pmTickText), false, 'can be turned off');
assert.strictEqual(pm.apply({ text: 'hi' }, { ...cfg }, '6@s.whatsapp.net').text.trimEnd().split('\n').pop().replace(/\u00a0/g, ''), pm.cfgOf(cfg).pmTickText, 'no clock before the mark');
assert.deepStrictEqual(pm.apply({ text: 'hi' }, { ...cfg, pmEnabled: false }, '4@s.whatsapp.net'), { text: 'hi' }, 'off means untouched');
assert.deepStrictEqual(pm.apply({ react: { text: 'x' } }, cfg, '5@s.whatsapp.net'), { react: { text: 'x' } }, 'reactions untouched');
assert.ok(out.text.trimEnd().split('\n').pop().startsWith('\u00a0'), 'padded so the mark sits at the right, beside the clock');
console.log('tick ok');

// ladybug theme: bottom mark only, nothing on top
{
  const lc = pm.theme('ladybug');
  const o = pm.apply({ text: 'a reply that is long enough to measure', contextInfo: { externalAdReply: { title: 'AI LADYBUG MINI' } } }, lc, '9@s.whatsapp.net');
  assert.ok(!(o.contextInfo && o.contextInfo.externalAdReply), 'no header card on top');
  assert.ok(!/LADYBUG MINI|Verified|Crafted/i.test(o.text), 'no header or signature text');
  assert.ok(o.text.trimEnd().endsWith(pm.cfgOf(lc).pmTickText), 'bottom mark present');
  assert.ok(o.text.startsWith('a reply'), 'body starts the message');
  console.log('ladybug theme ok');
}
