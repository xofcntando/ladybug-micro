/**
 * Ladybug Micro loader (utils/humanize.js inside the bot). Generated from src/shim.js by the installer.
 *
 * This is the only part of Micro that stays fixed in the bot. It keeps the bot's hooks working
 * and decides WHICH core to run:
 *   - the core that was installed with it (utils/humanize-core.js), or
 *   - a newer core downloaded from the Micro service, but ONLY if it carries a valid signature
 *     from the Micro release key and its hash matches. Anything else is ignored.
 *
 * Safety rules (enforced by test/privacy.test.js):
 *   - connects only to MICRO_URL (default: your Micro service), never to GitHub, never follows redirects
 *   - code is signed with an Ed25519 key; the matching PUBLIC key is embedded below
 *   - a downloaded core that does not survive 3 starts in a row is skipped for an hour
 *   - upgrades only go forward, and take effect on the next bot restart
 *   - MICRO_AUTOUPDATE=0 pins the bot to the installed core (use it where change control is required)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');

const BASE = String(process.env.MICRO_URL || '__MICRO_URL__').replace(/\/+$/, '');
const BUNDLED = '__BUNDLED_VERSION__';
const PUBLIC_KEY = `__PUBLIC_KEY__`;
const DIR = process.env.MICRO_DATA_DIR || path.join(__dirname, '../database');
if (!process.env.MICRO_DATA_DIR) process.env.MICRO_DATA_DIR = DIR;
const UP = path.join(DIR, 'micro');
const CORE_FILE = path.join(UP, 'core.js');
const MANIFEST_FILE = path.join(UP, 'manifest.json');
const BOOT_FILE = path.join(UP, 'boot.json');
const CORE_MAX = 600 * 1024;
const enabled = () => !/^(0|false|off|no)$/i.test(process.env.MICRO_AUTOUPDATE || '');
const CONNECTED_AT = Date.now();

const cmp = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
  return 0;
};
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Returns the signed payload object, or null when the signature does not verify. */
function verifyEnvelope(text) {
  try {
    const env = JSON.parse(text);
    if (typeof env.payload !== 'string' || typeof env.sig !== 'string') return null;
    if (!crypto.verify(null, Buffer.from(env.payload, 'utf8'), PUBLIC_KEY, Buffer.from(env.sig, 'base64'))) return null;
    const p = JSON.parse(env.payload);
    return p && /^\d+\.\d+\.\d+$/.test(String(p.version)) && p.files && p.files.core ? p : null;
  } catch (_) { return null; }
}

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } }
function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', data);
  fs.renameSync(file + '.tmp', file);
}

/** A downloaded core that is newer than the installed one and fully verified, or null. */
function verifiedDownload() {
  try {
    if (!enabled()) return null;
    const p = verifyEnvelope(fs.readFileSync(MANIFEST_FILE, 'utf8'));
    if (!p || cmp(p.version, BUNDLED) <= 0) return null;
    const code = fs.readFileSync(CORE_FILE);
    if (code.length !== p.files.core.size || sha(code) !== p.files.core.sha256) return null;
    const boot = readJson(BOOT_FILE) || {};
    // 3 starts in a row that did not survive 60 s: skip this core for an hour, then try again
    if (boot.version === p.version && boot.tries >= 3 && Date.now() - (boot.at || 0) < 60 * 60 * 1000) return null;
    return p;
  } catch (_) { return null; }
}

let core, running = BUNDLED, pending = null;
const dl = verifiedDownload();
if (dl) {
  try {
    const boot = readJson(BOOT_FILE) || {};
    const fresh = boot.version === dl.version && Date.now() - (boot.at || 0) < 60 * 60 * 1000;
    writeAtomic(BOOT_FILE, JSON.stringify({ version: dl.version, tries: fresh ? (boot.tries || 0) + 1 : 1, at: Date.now() }));
    core = require(CORE_FILE);
    if (!core || core.VERSION !== dl.version || typeof core.humanizeSocket !== 'function') throw new Error('bad core');
    running = dl.version;
    const ok = setTimeout(() => { try { writeAtomic(BOOT_FILE, JSON.stringify({ version: dl.version, tries: 0, at: Date.now() })); } catch (_) { /* ignore */ } }, 60 * 1000);
    if (ok.unref) ok.unref();
  } catch (e) {
    console.error('[micro] downloaded core rejected, using installed core:', e.message);
    core = null;
  }
}
if (!core) core = require('./humanize-core');

function allowed(u) {
  try {
    const x = new URL(u);
    if (x.protocol === 'https:') return x;
    if (x.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(x.hostname)) return x; // local testing only
  } catch (_) { /* fall through */ }
  return null;
}
function get(u, max) {
  return new Promise((resolve, reject) => {
    const x = allowed(u);
    if (!x) return reject(new Error('url not allowed'));
    const req = (x.protocol === 'https:' ? https : http).get(x, { timeout: 10000, headers: { 'user-agent': 'ladybug-micro-updater' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('http ' + res.statusCode)); } // redirects are refused on purpose
      const parts = []; let n = 0;
      res.on('data', (c) => { n += c.length; if (n > max) { req.destroy(new Error('too large')); } else parts.push(c); });
      res.on('end', () => resolve(Buffer.concat(parts)));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

let busy = false;
async function checkNow() {
  if (!enabled()) return 'auto-update is off';
  if (busy) return 'a check is already running';
  busy = true;
  try {
    const raw = (await get(BASE + '/updates/manifest.json', 20 * 1024)).toString('utf8');
    const p = verifyEnvelope(raw);
    if (!p) return 'rejected: signature did not verify (nothing changed)';
    if (cmp(p.version, running) <= 0) return `up to date (v${running})`;
    if (pending && cmp(p.version, pending) <= 0) return `v${pending} is already downloaded`;
    if (!(p.files.core.size > 0 && p.files.core.size <= CORE_MAX)) return 'rejected: bad size';
    const code = await get(BASE + '/updates/core.js', CORE_MAX);
    if (code.length !== p.files.core.size || sha(code) !== p.files.core.sha256) return 'rejected: file did not match the signed hash (nothing changed)';
    writeAtomic(CORE_FILE, code);
    writeAtomic(MANIFEST_FILE, raw); // manifest last: a half-finished update never verifies
    pending = p.version;
    try { core.audit('update', { to: p.version }); } catch (_) { /* ignore */ }
    console.log(`[micro] v${p.version} downloaded and verified, active after the next restart`);
    return `downloaded v${p.version}`;
  } catch (e) {
    return 'could not check: ' + e.message; // offline is fine, the bot keeps running as is
  } finally { busy = false; }
}

core.attachShim({ checkNow, status: () => ({ enabled: enabled(), url: BASE, running, pending, connected: true, since: CONNECTED_AT }) });
if (enabled() && !/^(0|false|off|no)$/i.test(process.env.LADYBUG_HUMANIZE || '')) {
  const first = setTimeout(() => { checkNow(); }, 15000 + Math.floor(Math.random() * 15000));
  const every = setInterval(() => { checkNow(); }, 6 * 60 * 60 * 1000);
  if (first.unref) first.unref();
  if (every.unref) every.unref();
}
function attach(sock) {
  try {
    if (!sock || typeof sock.sendMessage !== 'function' || sock.__microAttached) return sock;
    const original = sock.sendMessage.bind(sock);
    const bridge = {
      sendMessage: original,
      sendPresenceUpdate: (type, jid) => (typeof sock.sendPresenceUpdate === 'function' ? sock.sendPresenceUpdate(type, jid) : Promise.resolve()),
      readMessages: (keys) => (typeof sock.readMessages === 'function' ? sock.readMessages(keys) : Promise.resolve()),
    };
    const paced = core.humanizeSocket(bridge);
    sock.sendMessage = (jid, content, options) => paced.sendMessage(jid, content, options);
    sock.__microAttached = true;
    console.log(`[micro] ✅ Micro connected — Ladybug Micro v${core.VERSION} (preset: ${core.load().preset}, auto-update: ${enabled() ? 'on' : 'off'})`);
  } catch (e) { console.error('[micro] attach failed:', e.message); }
  return sock;
}
core.attach = attach;
module.exports = core;
