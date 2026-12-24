const assert = require('assert');
const safeSend = require('../src/safeSend');

(async () => {
  // payload sanitising
  assert.deepStrictEqual(safeSend.sanitizePayload({ text: 'hi', __noSplit: true }), { text: 'hi' });
  assert.deepStrictEqual(safeSend.sanitizePayload({ text: 'hi', __noCard: true }), { text: 'hi' });
  assert.deepStrictEqual(safeSend.sanitizePayload({ text: 'hi', _internal: 1 }), { text: 'hi' });
  assert.deepStrictEqual(safeSend.sanitizePayload({ text: 'hi', caption: 'x' }), { text: 'hi' });
  assert.deepStrictEqual(safeSend.sanitizePayload({ text: 'hi', footer: 'f' }), { text: 'hi' });
  assert.deepStrictEqual(safeSend.sanitizePayload({ text: 'hi', contextInfo: { externalAdReply: { title: 'x' } } }), { text: 'hi' });
  assert.deepStrictEqual(safeSend.sanitizePayload({ image: {}, caption: 'pic', footer: 'f' }), { image: {}, caption: 'pic' });
  assert.deepStrictEqual(safeSend.sanitizePayload({ text: 'Menu', buttons: [], footer: 'f' }), { text: 'Menu', buttons: [], footer: 'f' });
  const carded = safeSend.sanitizePayload({ text: 'hi', contextInfo: { externalAdReply: { title: 'x' } }, __allowCard: true });
  assert.ok(carded.contextInfo && carded.contextInfo.externalAdReply);
  assert.ok(!('__allowCard' in carded));

  // blocked system jids
  assert.ok(safeSend.isBlockedJid('status@broadcast'));
  assert.ok(safeSend.isBlockedJid('123@broadcast'));
  assert.ok(safeSend.isBlockedJid('123@newsletter'));
  assert.ok(!safeSend.isBlockedJid('263771234567@s.whatsapp.net'));
  assert.ok(!safeSend.isBlockedJid('120363000000000001@g.us'));

  // duplicate suppression + blocking + flag stripping at the socket
  const out = [];
  const sock = { sendMessage: async (jid, payload) => { out.push({ jid, payload }); return { key: { id: 'm' + out.length } }; } };
  safeSend.install(sock, { minGapMs: 0, maxGapMs: 0, chatPerMinute: 0, globalPerMinute: 0, duplicateWindowMs: 60000 });
  const r1 = await sock.sendMessage('263771234567@s.whatsapp.net', { text: 'same', __noSplit: true });
  const r2 = await sock.sendMessage('263771234567@s.whatsapp.net', { text: 'same' });
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual(out[0].payload, { text: 'same' });
  assert.ok(String(r2.key.id).startsWith('dup-') && !!r1.key.id);
  const blocked = await sock.sendMessage('status@broadcast', { text: 'nope' });
  assert.ok(String(blocked.key.id).startsWith('blocked-'));
  assert.strictEqual(out.length, 1);
  // reactions/actions pass straight through and are not deduped
  await sock.sendMessage('263771234567@s.whatsapp.net', { react: { text: '✅', key: {} } });
  await sock.sendMessage('263771234567@s.whatsapp.net', { react: { text: '✅', key: {} } });
  assert.strictEqual(out.length, 3);

  // per-chat pacing (jittered gap)
  const times = [];
  const pacedSock = { sendMessage: async () => { times.push(Date.now()); return { key: { id: 'p' + times.length } }; } };
  safeSend.install(pacedSock, { minGapMs: 60, maxGapMs: 60, chatPerMinute: 0, globalPerMinute: 0, duplicateWindowMs: 0 });
  await Promise.all([
    pacedSock.sendMessage('a@s.whatsapp.net', { text: 'one' }),
    pacedSock.sendMessage('a@s.whatsapp.net', { text: 'two' }),
  ]);
  assert.strictEqual(times.length, 2);
  assert.ok(times[1] - times[0] >= 55, 'gap enforced, got ' + (times[1] - times[0]));

  // per-chat minute cap (2/min)
  const capTimes = [];
  const capSock = { sendMessage: async () => { capTimes.push(Date.now()); return { key: { id: 'c' + capTimes.length } }; } };
  safeSend.install(capSock, { minGapMs: 0, maxGapMs: 0, chatPerMinute: 2, globalPerMinute: 0, duplicateWindowMs: 0 });
  await capSock.sendMessage('b@s.whatsapp.net', { text: '1' });
  await capSock.sendMessage('b@s.whatsapp.net', { text: '2' });
  let thirdDone = false;
  const third = capSock.sendMessage('b@s.whatsapp.net', { text: '3' }).then(() => { thirdDone = true; });
  await new Promise((r) => setTimeout(r, 120));
  assert.strictEqual(thirdDone, false, 'third message waits for the minute window');
  safeSend.reset(capSock);
  await new Promise((r) => setTimeout(r, 20));
  // reset clears state; the queued third still finishes eventually, so just don't hang the test
  void third;
  console.log('safe-send: all tests passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
