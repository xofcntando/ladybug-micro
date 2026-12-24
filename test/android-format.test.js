const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.MICRO_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-android-'));
const h = require('../src/humanize');
const pm = require('../src/premiummark');
const safeSend = require('../src/safeSend');
const parse = require('../src/messageParse');

(async () => {
  // ---- defaults: plain text, no card, watermark off ----
  h._reset();
  const cfg = h.settings();
  assert.strictEqual(cfg.watermark, '');
  assert.strictEqual(cfg.preset, 'personal');
  assert.strictEqual(cfg.markStyle, 'text');
  assert.deepStrictEqual(h.applyWatermark({ text: 'hello' }, cfg), { text: 'hello' });
  assert.strictEqual(h.applyWatermark({ text: 'hello' }, { watermark: 'AI X', markStyle: 'badge' }).contextInfo, undefined);
  assert.strictEqual(pm.DEFAULTS.pmEnabled, false);
  assert.deepStrictEqual(pm.apply({ text: 'hello' }, h.load()), { text: 'hello' });

  // explicit watermark is text-only, never an externalAdReply card
  const marked = h.applyWatermark({ text: 'hello' }, { watermark: 'AI X', markStyle: 'text', markFont: 'plain', markPos: 'top' });
  assert.strictEqual(marked.text, 'AI X\nhello');
  assert.strictEqual(marked.contextInfo, undefined);

  // ---- plain payload through the socket is exactly { text } ----
  const sent = [];
  const raw = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return { key: { id: 's' + sent.length } }; } };
  const hs = h.humanizeSocket(h.markSocket(raw));
  await hs.sendMessage('263771234567@s.whatsapp.net', { text: 'hello' });
  assert.deepStrictEqual(sent[0].payload, { text: 'hello' });
  assert.ok(!('contextInfo' in sent[0].payload));

  // ---- __noSplit stripped and not split ----
  h._reset();
  h.save({ enabled: true, limit: 0, split: true, splitMin: 80, splitMax: 3, typing: false, read: false });
  const long = 'First sentence is here and it is long enough to matter. ' +
    'Second sentence follows and keeps the reply going for a while. ' +
    'Third sentence closes the message so we have three bursts in total.';
  sent.length = 0;
  await hs.sendMessage('263771234567@s.whatsapp.net', { text: long, __noSplit: true });
  assert.strictEqual(sent.length, 1, '__noSplit goes out as one message');
  assert.ok(!Object.keys(sent[0].payload).some((k) => k.startsWith('_')), 'internal flag stripped');
  assert.strictEqual(sent[0].payload.text, long);

  // without __noSplit the same long text is split
  sent.length = 0;
  await hs.sendMessage('263771234567@s.whatsapp.net', { text: long });
  assert.ok(sent.length >= 2 && sent.length <= 3, 'burst split works normally');

  // markSocket also strips flags
  const ms = [];
  const raw2 = { sendMessage: async (j, p) => { ms.push(p); return { key: { id: 'm' + ms.length } }; } };
  h.markSocket(raw2);
  await raw2.sendMessage('a@s.whatsapp.net', { text: 'hi', __noSplit: true, __noCard: true, _x: 1 });
  assert.deepStrictEqual(ms[0], { text: 'hi' });

  // premium mark: no card unless pmEnabled explicitly true; flags stripped
  h._reset();
  const pms = [];
  const raw3 = { sendMessage: async (j, p) => { pms.push(p); return { key: { id: 'pm' + pms.length } }; } };
  const wrappedPm = pm.wrap(raw3);
  await wrappedPm.sendMessage('a@s.whatsapp.net', { text: 'hello', __noCard: true });
  assert.deepStrictEqual(pms[0], { text: 'hello' });
  h.save(pm.theme('premium'));
  pms.length = 0;
  await wrappedPm.sendMessage('a@s.whatsapp.net', { text: 'hello' });
  assert.ok(pms[0].contextInfo && pms[0].contextInfo.externalAdReply, 'explicitly enabled premium mark may use its card');
  assert.strictEqual(pms[0].__allowCard, true, 'approved card is marked for safeSend');

  // safeSend keeps approved card but strips unapproved
  assert.ok(safeSend.sanitizePayload(pms[0]).contextInfo.externalAdReply);
  assert.strictEqual(safeSend.sanitizePayload({ text: 'x', contextInfo: { externalAdReply: {} } }).contextInfo, undefined);

  // ---- message parsing: Android + LID ----
  const lidSender = '123456789012345@lid';
  const pnSender = '263771111111@s.whatsapp.net';
  const androidMsg = {
    key: { remoteJid: '120363000000000001@g.us', participant: lidSender, participantAlt: pnSender, id: 'A1' },
    message: { extendedTextMessage: { text: '.ping', contextInfo: {} } },
  };
  const content = parse.unwrapMessage(androidMsg.message);
  assert.strictEqual(parse.extractBody(content), '.ping');
  assert.ok(parse.extractBody(content).startsWith('.'));
  assert.strictEqual(await parse.resolveSenderJid({}, androidMsg), pnSender);

  const fakeSock = { signalRepository: { lidMapping: { getPNForLID: async () => '263772222222@s.whatsapp.net' } } };
  const lidOnly = { key: { remoteJid: '120363000000000001@g.us', participant: '999888777666555@lid', id: 'A2' }, message: { conversation: '.menu' } };
  assert.strictEqual(await parse.resolveSenderJid(fakeSock, lidOnly), '263772222222@s.whatsapp.net');

  const pnMsg = { key: { remoteJid: pnSender, id: 'P1' }, message: { conversation: '.ping' } };
  assert.strictEqual(await parse.resolveSenderJid({}, pnMsg), pnSender);
  assert.strictEqual(parse.extractBody(parse.unwrapMessage(pnMsg.message)), '.ping');

  const wrapped = { ephemeralMessage: { message: { viewOnceMessageV2: { message: { documentWithCaptionMessage: { message: { extendedTextMessage: { text: '.ai hi' } } } } } } } };
  assert.strictEqual(parse.extractBody(parse.unwrapMessage(wrapped)), '.ai hi');
  assert.strictEqual(parse.extractBody(parse.unwrapMessage({ editedMessage: { message: { conversation: '.help' } } })), '.help');
  assert.strictEqual(parse.extractBody(parse.unwrapMessage({ deviceSentMessage: { message: { conversation: '.ping' } } })), '.ping');
  assert.strictEqual(parse.extractBody({ imageMessage: { caption: '.sticker' } }), '.sticker');
  assert.strictEqual(parse.extractBody({ videoMessage: { caption: '.play x' } }), '.play x');
  assert.strictEqual(parse.extractBody({ documentMessage: { caption: '.ai doc' } }), '.ai doc');
  assert.strictEqual(parse.extractBody({ buttonsResponseMessage: { selectedButtonId: 'menu_home' } }), 'menu_home');
  assert.strictEqual(parse.extractBody({ templateButtonReplyMessage: { selectedDisplayText: 'Yes' } }), 'Yes');
  assert.strictEqual(parse.extractBody({ listResponseMessage: { title: 'Section 1' } }), 'Section 1');
  assert.ok(parse.isSystemJid('status@broadcast') && parse.isSystemJid('123@newsletter'));
  assert.ok(!parse.isSystemJid(pnSender) && !parse.isSystemJid(lidSender));
  assert.strictEqual(parse.timestampMs({ toNumber: () => 1700000000 }), 1700000000000);

  // index exports both helpers
  const index = require('../src/index');
  assert.strictEqual(index.safeSend, safeSend);
  assert.strictEqual(index.messageParse, parse);

  console.log('android-format: all tests passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
