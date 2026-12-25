process.env.MICRO_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/fit-');
const assert = require('assert');
const h = require('../src/humanize');
const pm = require('../src/premiummark');

(async () => {
  // --- measuring
  assert.strictEqual(pm.width(''), 0);
  assert.ok(pm.width('iii') < pm.width('MMM'), 'narrow glyphs measure narrower than capitals');
  assert.strictEqual(pm.width('\u200b\u200c\u200d'), 0, 'zero-width characters take no room');
  assert.ok(pm.width('🪶') >= 2, 'emoji are two columns');
  assert.ok(pm.width(pm.style('AI', 'bold')) > pm.width('AI'), 'math fonts are wider than plain text');
  assert.strictEqual(pm.truncate('short', 30), 'short');
  const cut = pm.truncate('Luxury Edition Concierge Service Desk Team', 20);
  assert.ok(cut.endsWith('\u2026') && pm.width(cut) <= 20, 'truncate ends in an ellipsis and fits');

  // --- every theme fits its budget with every frame
  for (const t of Object.keys(pm.THEMES)) {
    for (const f of pm.FRAMES) {
      const cfg = { ...pm.theme(t), pmFrame: f, pmDate: true, pmTime: true, pmVerify: true };
      const r = pm.render(cfg);
      const c = pm.cfgOf(cfg);
      const oneLine = r.display.split('\n').find((l) => !/^[\u2554\u255a\u256d\u2570\u250f\u2517]/.test(l));
      assert.ok(pm.width(oneLine) <= c.pmMaxWidth + 0.5, `${t}/${f} fits: ${pm.width(oneLine)} > ${c.pmMaxWidth}`);
      assert.ok(pm.width(pm.cardBody(r, c)) <= 30, `${t} card body <= 30`);
    }
  }
  // a long custom title is shortened, never wrapped, and the clock survives when it can
  const long = pm.render({ ...pm.theme('minimal'), pmTitle: 'The Very Long Name Of A Customer Service Assistant', pmTime: true });
  assert.ok(long.trimmed && long.display.includes('\u2026'));
  assert.ok(pm.width(long.title) <= 34);

  // --- the card subtitle never repeats the clock or "Verified"
  const lux = pm.cfgOf(pm.theme('luxury'));
  const r = pm.render(lux, new Date('2026-12-25T02:58:00'));
  const body = pm.cardBody(r, lux, new Date('2026-12-25T02:58:00'));
  assert.ok(!/02:58/.test(body) || !/02:58/.test(r.title), 'time appears once');
  assert.ok((body.match(/verified/gi) || []).length <= 1);
  assert.ok(pm.width(body) <= 30);
  assert.strictEqual(pm.cardBody({ title: 'x', tagline: 'Premium AI \u00b7 Verified' }, { pmFit: true, pmMaxWidth: 34, pmVerify: true, pmTime: false, pmDate: false }), 'Premium AI \u00b7 Verified');

  // --- multi-line frames carry no side walls and a capped rule
  const box = pm.render({ ...pm.theme('premium'), pmFrame: 'double' }).display.split('\n');
  assert.strictEqual(box.length, 3);
  assert.ok(!box[1].startsWith('\u2551') && !box[1].endsWith('\u2551'));
  assert.ok([...box[0]].length <= 22, 'frame rule is capped');

  // --- autofit
  const menu = '\u2554' + '\u2550'.repeat(40) + '\u2557\n\u2551 MENU \u2551\n\u255a' + '\u2550'.repeat(40) + '\u255d\n' + '\u2501'.repeat(60) + '\n\n\n\n\nend';
  const fixed = pm.autofit(menu, 18);
  for (const line of fixed.split('\n')) assert.ok(line.length <= 24, 'no long rule survives: ' + line.length);
  assert.ok(fixed.startsWith('\u2554' + '\u2550'.repeat(18) + '\u2557'), 'corners kept, run clamped');
  assert.ok(!/\n{4,}/.test(fixed), 'blank-line runs collapse');
  assert.strictEqual(pm.autofit(fixed, 18), fixed, 'idempotent');
  const fence = '```\n' + '\u2550'.repeat(40) + '\n```';
  assert.strictEqual(pm.autofit(fence, 18), fence, 'code fences untouched');
  assert.strictEqual(pm.autofit('see https://a.com/?x=========', 18), 'see https://a.com/?x=========', 'urls untouched');
  assert.strictEqual(pm.autofit('--------------------------------------', 10), '----------', 'weak rules clamp');
  assert.strictEqual(pm.autofit('---', 10), '---', 'markdown hr untouched');

  // --- fit works even when the watermark is off, and never touches protocol payloads
  const wide = { text: '\u2550'.repeat(50) + '\nhello' };
  assert.ok(pm.apply(wide, { pmEnabled: false }).text.split('\n')[0].length === 18);
  const react = { react: { text: '\u2550'.repeat(50), key: {} } };
  assert.strictEqual(pm.fitContent(react, {}), react);
  assert.strictEqual(pm.apply(wide, { pmEnabled: false, pmFit: false }), wide, 'fit can be switched off');

  // --- thumbnails: the Ntandomods mark is the default, the old ladybug stays available
  const on = { ...pm.theme('premium') };
  const card = pm.apply({ text: 'hello there' }, on, 'a@s.whatsapp.net').contextInfo.externalAdReply;
  assert.ok(Buffer.isBuffer(card.thumbnail) && card.thumbnail.equals(pm.THUMBS.ntandomods));
  assert.ok(card.thumbnail.length < 6000, 'thumbnail stays tiny');
  assert.ok(pm.THUMBS.ntandomods[0] === 0xff && pm.THUMBS.ntandomods[1] === 0xd8, 'valid JPEG');
  const lady = pm.apply({ text: 'hello there' }, { ...on, pmThumb: 'ladybug' }, 'b@s.whatsapp.net').contextInfo.externalAdReply;
  assert.ok(lady.thumbnail.equals(pm.THUMBS.ladybug));
  const none = pm.apply({ text: 'hello there' }, { ...on, pmThumb: 'none' }, 'c@s.whatsapp.net').contextInfo.externalAdReply;
  assert.ok(!none.thumbnail);
  assert.ok(pm.width(card.title) <= 34 && pm.width(card.body) <= 30);

  // --- smart tagging
  pm._resetTags();
  const dm = '263771234567@s.whatsapp.net';
  const grp = '120363000000000000@g.us';
  assert.ok(pm.apply({ text: 'hello there' }, { ...on, pmChats: 'private' }, grp).contextInfo === undefined, 'private-only skips groups');
  assert.ok(pm.apply({ text: 'hello there' }, { ...on, pmChats: 'groups' }, dm).contextInfo === undefined, 'groups-only skips DMs');
  assert.ok(pm.apply({ text: 'ok' }, { ...on, pmMinChars: 10 }, dm).contextInfo === undefined, 'short replies are not tagged');
  assert.ok(pm.apply({ text: 'a long enough reply' }, { ...on, pmMinChars: 10 }, dm).contextInfo, 'longer replies are');
  pm._resetTags();
  const every = { ...on, pmEvery: 30 };
  assert.ok(pm.apply({ text: 'first reply' }, every, dm).contextInfo, 'first reply is tagged');
  assert.ok(pm.apply({ text: 'second reply' }, every, dm).contextInfo === undefined, 'second reply inside the window is not');
  assert.ok(pm.apply({ text: 'other chat' }, every, '263770000000@s.whatsapp.net').contextInfo, 'other chats are independent');
  assert.ok(pm.shouldTag({ text: 'x'.repeat(20) }, pm.cfgOf({ pmEvery: 30 }), dm, Date.now() + 31 * 60000), 'window expires');

  // --- tagline rotation
  const rot = { ...pm.theme('premium'), pmTaglines: ['One', 'Two'] };
  const seen = new Set([pm.render(rot).tagline, pm.render(rot).tagline, pm.render(rot).tagline]);
  assert.deepStrictEqual([...seen].sort(), ['One', 'Two']);

  // --- footers (menus) stay on one line
  const f = pm.apply({ text: 'Choose', buttons: [{ text: 'A' }] }, { ...pm.theme('premium'), pmFrame: 'double' }, dm);
  assert.ok(!f.footer.includes('\n') && pm.width(f.footer) <= 60);

  // --- settings survive a save/load round trip
  h.save({ pmFit: false, pmEvery: 15, pmChats: 'private', pmTaglines: ['A', 'B'], pmThumb: 'none', pmMaxWidth: 28 });
  const c = pm.cfgOf(h.load());
  assert.strictEqual(c.pmFit, false);
  assert.strictEqual(c.pmEvery, 15);
  assert.strictEqual(c.pmChats, 'private');
  assert.deepStrictEqual(c.pmTaglines, ['A', 'B']);
  assert.strictEqual(c.pmThumb, 'none');
  assert.strictEqual(c.pmMaxWidth, 28);
  // junk is clamped
  const junk = pm.cfgOf({ pmMaxWidth: 9999, pmRule: -1, pmChats: 'x', pmThumb: 'x', pmEvery: 'zz', pmTaglines: 'nope' });
  assert.deepStrictEqual([junk.pmMaxWidth, junk.pmRule, junk.pmChats, junk.pmThumb, junk.pmEvery, junk.pmTaglines], [60, 4, 'all', 'ntandomods', 0, []]);

  // --- lint
  const l = pm.lint({ ...pm.theme('neon'), pmFit: true });
  assert.ok(l.titleOk && l.cardBodyWidth <= 30);
  assert.ok(l.warnings.some((w) => /bubble/.test(w)), 'wide fonts are flagged');
  assert.ok(pm.lint({ pmFit: false }).warnings.some((w) => /Fit is off/.test(w)));

  // --- the socket wrapper fits menus even with the watermark off, and passes everything on
  const sent = [];
  const sock = { sendMessage: async (j, c2) => { sent.push(c2); return { key: { id: '1' } }; } };
  h.save({ pmEnabled: false, pmFit: true, pmRule: 18, pmEvery: 0, pmChats: 'all', pmTaglines: [], pmMaxWidth: 34 });
  await pm.wrap(sock).sendMessage(dm, { text: '\u2550'.repeat(44) + '\nMENU' });
  assert.strictEqual(sent[0].text.split('\n')[0].length, 18);
  console.log('fit: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
