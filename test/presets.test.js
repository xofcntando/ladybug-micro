const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-'));
process.env.MICRO_DATA_DIR = dir;
const h = require('../src/humanize');

// business hours: 1 = Monday ... 7 = Sunday (2026-12-14 is a Monday)
const hrs = { from: '09:00', to: '17:00', days: [1, 2, 3, 4, 5] };
assert.ok(h.isOpen(hrs, new Date(2026, 11, 14, 10, 0)));
assert.ok(!h.isOpen(hrs, new Date(2026, 11, 14, 18, 0)));
assert.ok(!h.isOpen(hrs, new Date(2026, 11, 13, 10, 0)), 'Sunday closed');
assert.ok(h.isOpen(null), 'no hours = always open');
const night = { from: '22:00', to: '06:00', days: [1] };
assert.ok(h.isOpen(night, new Date(2026, 11, 15, 2, 0)), 'Tuesday 02:00 belongs to Monday night shift');
assert.ok(!h.isOpen(night, new Date(2026, 11, 14, 2, 0)), 'Monday 02:00 does not');

// settings are repaired and clamped
h._reset();
h.save({ limit: 9999, afterHours: 'a\nb', link: 'https://github.com/x/y' });
assert.strictEqual(h.settings().limit, 60);
assert.strictEqual(h.settings().afterHours, 'a b');
assert.strictEqual(h.settings().link, '');
assert.ok(!('salt' in h.settings()), 'audit salt is never exposed');

// regulated preset: disclosure, audit, dedupe and limit cannot be switched off
h._reset();
assert.ok(h.applyPreset('bank'));
assert.strictEqual(h.settings().preset, 'regulated');
const r = h.save({ enabled: false, watermark: '', dedupe: false, audit: false, limit: 0 });
assert.ok(r.blocked.length === 5, 'all five refused');
const s = h.settings();
assert.ok(s.enabled && s.dedupe && s.audit && s.watermark.length > 0 && s.limit >= 1 && s.limit <= 10);
assert.ok(h.applyWatermark({ text: 'Your balance is ready' }).text.includes(s.watermark), 'disclosure is on every text');
// a hand-edited settings file cannot weaken it either
fs.writeFileSync(path.join(dir, 'humanize.json'), JSON.stringify({ preset: 'regulated', watermark: '', enabled: false, dedupe: false, limit: 0, audit: false }));
h._reset();
assert.ok(h.settings().watermark && h.settings().enabled && h.settings().dedupe && h.settings().audit);

// audit trail holds metadata only
h._reset();
h.applyPreset('business');
const sock = { sendMessage: async () => ({}), sendPresenceUpdate: async () => {}, readMessages: async () => {} };
h.onIncoming(sock, { key: { id: 'A1', remoteJid: '263771234567@s.whatsapp.net' }, message: { conversation: 'my pin is 1234' } }, { sender: '263771234567@s.whatsapp.net' });
const log = fs.readFileSync(path.join(dir, 'humanize-audit.jsonl'), 'utf8');
assert.ok(log.includes('"type":"handled"'));
assert.ok(!log.includes('263771234567') && !log.includes('1234'), 'no phone numbers or message text on disk');
assert.notStrictEqual(h.anon('a@s.whatsapp.net'), h.anon('b@s.whatsapp.net'));

// after-hours note goes out once per customer, only as a reply, never to the owner
h._reset();
h.applyPreset('personal');
const sent = [];
const sock2 = { sendMessage: async (j, c) => { sent.push(c.text); }, sendPresenceUpdate: async () => {}, readMessages: async () => {} };
h.save({ hours: { from: '00:00', to: '00:01', days: [1, 2, 3, 4, 5, 6, 7] }, afterHours: 'We reply at 09:00.', read: false, typing: false });
const m = (id) => ({ key: { id, remoteJid: '1@s.whatsapp.net' } });
h.onIncoming(sock2, m('x1'), { sender: 'c1' });
h.onIncoming(sock2, m('x2'), { sender: 'c1' });
h.onIncoming(sock2, { key: { id: 'x3', remoteJid: '2@s.whatsapp.net' } }, { sender: 'o', isOwner: true });
assert.deepStrictEqual(sent, ['We reply at 09:00.']);
console.log('presets: all tests passed');
