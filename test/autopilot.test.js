const assert = require('assert');
const ap = require('../src/autopilot');

(async () => {
  // 1. Failed voice note -> normal audio -> document -> text
  const calls = [];
  const sock = { sendMessage: async (jid, content) => {
    calls.push(content);
    if ('audio' in content || 'document' in content) throw new Error('audio rejected');
    return { key: { id: 'x' } };
  } };
  ap.install(sock, { retryDelayMs: 0 });
  const res = await sock.sendMessage('a@s.whatsapp.net', { audio: Buffer.from('x'), ptt: true, mimetype: 'audio/ogg; codecs=opus' });
  assert.ok(res && res.key);
  assert.ok(calls.some((c) => c.ptt === false), 'tried non-ptt audio');
  assert.ok(calls.some((c) => 'document' in c), 'tried document');
  assert.ok(calls.some((c) => typeof c.text === 'string' && /audio/i.test(c.text)), 'fell back to text');
  assert.strictEqual(sock.autopilot.stats.fallbacks, 1, 'one successful fallback');

  // 2. Failed button menu -> plain text with labels
  const sent = [];
  const sock2 = { sendMessage: async (jid, content) => {
    if (content.buttons) throw new Error('buttons unsupported');
    sent.push(content);
    return { key: { id: 'y' } };
  } };
  ap.install(sock2, { retryDelayMs: 0 });
  await sock2.sendMessage('g@g.us', { text: 'Choose a section', footer: 'x', buttons: [{ text: 'All commands' }, { text: 'Search' }] });
  assert.strictEqual(sent.length, 1);
  assert.ok(/Choose a section/.test(sent[0].text) && /All commands/.test(sent[0].text) && /Search/.test(sent[0].text));

  // 3. Branded text with contextInfo -> plain text on failure
  const sent3 = [];
  const sock3 = { sendMessage: async (jid, content) => {
    if (content.contextInfo) throw new Error('ad card rejected');
    sent3.push(content);
    return { key: { id: 'z' } };
  } };
  ap.install(sock3, { retryDelayMs: 0 });
  await sock3.sendMessage('a@s.whatsapp.net', { text: 'hello', contextInfo: { externalAdReply: { title: 'x' } } });
  assert.deepStrictEqual(sent3, [{ text: 'hello' }]);

  // 4. Silent command is retried once, then gets a fallback notice
  const out = [];
  const sock4 = { sendMessage: async (jid, content) => { out.push(content); return { key: { id: 'n' } }; } };
  ap.install(sock4, { graceMs: 0, retryDelayMs: 0 });
  let runs = 0;
  const r = await ap.run(sock4, { key: { remoteJid: 'c@s.whatsapp.net' } }, 'audio', async () => { runs++; });
  assert.strictEqual(runs, 2, 'silent command retried once');
  assert.ok(r.healed && r.silent);
  assert.ok(/audio/.test(out[0].text) && /visible reply/.test(out[0].text));
  assert.strictEqual(sock4.autopilot.stats.silent, 1);

  // 5. Command that throws -> fallback notice instead of silence
  const out5 = [];
  const sock5 = { sendMessage: async (jid, content) => { out5.push(content); return { key: { id: 'e' } }; } };
  ap.install(sock5, { graceMs: 0, retryDelayMs: 0 });
  const r5 = await ap.run(sock5, { key: { remoteJid: 'c@s.whatsapp.net' } }, 'menu', async () => { throw new Error('boom'); });
  assert.ok(r5.healed && /failed: boom/.test(out5[0].text));

  // 6. Command that sends normally is untouched and not retried
  const out6 = [];
  const sock6 = { sendMessage: async (jid, content) => { out6.push(content); return { key: { id: 'k' } }; } };
  ap.install(sock6, { graceMs: 0, retryDelayMs: 0 });
  let runs6 = 0;
  const r6 = await ap.run(sock6, { key: { remoteJid: 'c@s.whatsapp.net' } }, 'ping', async () => { runs6++; await sock6.sendMessage('c@s.whatsapp.net', { text: 'pong' }); });
  assert.strictEqual(runs6, 1); assert.ok(r6.ok && !r6.healed);
  assert.strictEqual(out6.length, 1);

  // 7. Install is idempotent
  const wrapped = ap.install(sock6);
  assert.strictEqual(wrapped, sock6);
  assert.strictEqual(sock6.autopilot.doctor().ok, true);
  console.log('autopilot: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
