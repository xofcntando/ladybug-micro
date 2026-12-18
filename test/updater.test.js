/** End to end: installed bot -> signed update served over HTTP -> verified, downloaded, applied on restart. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { buildCore, buildShim, sign } = require('../scripts/build');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
const kp = crypto.generateKeyPairSync('ed25519');
const evil = crypto.generateKeyPairSync('ed25519');
const pem = (k) => k.export({ type: 'spki', format: 'pem' });

// "bot" folder holding a shim built with the TEST public key and an OLD core 1.0.0
const bot = path.join(tmp, 'bot');
fs.mkdirSync(path.join(bot, 'utils'), { recursive: true });
const core = buildCore();
const oldCore = core.code.replace(/const VERSION = '[^']+'/, "const VERSION = '1.0.0'").replace('core v' + core.version, 'core v1.0.0');
fs.writeFileSync(path.join(bot, 'utils', 'humanize-core.js'), oldCore);

let served = null; // { manifest, code }
const srv = http.createServer((req, res) => {
  if (!served) { res.writeHead(404); return res.end(); }
  if (req.url === '/updates/manifest.json') { res.writeHead(200); return res.end(served.manifest); }
  if (req.url === '/updates/core.js') { res.writeHead(200); return res.end(served.code); }
  if (req.url === '/redirect/updates/manifest.json') { res.writeHead(302, { location: 'https://github.com/x' }); return res.end(); }
  res.writeHead(404); res.end();
}).listen(0, '127.0.0.1', () => run().then(() => { srv.close(); console.log('updater: all tests passed'); }, (e) => { srv.close(); console.error(e); process.exit(1); }));

function bootBot(env = {}, keepBoot = false) { // async: the test server lives in this process and must keep answering
  return new Promise((resolve, reject) => {
  if (!keepBoot) fs.rmSync(path.join(bot, 'database', 'micro', 'boot.json'), { force: true }); // each simulated restart is a clean one
  // fresh process = a bot restart; prints what the loader selected
  const shimFile = path.join(bot, 'utils', 'humanize.js');
  execFile('node', ['-e', `
    const h = require(${JSON.stringify(shimFile)});
    (async () => {
      const r = process.env.CHECK ? await h.shim().checkNow() : '';
      console.log(JSON.stringify({ v: h.VERSION, r, st: h.shim().status(), cmd: typeof h.command.execute }));
      process.exit(0);
    })();`], { encoding: 'utf8', env: { ...process.env, ...env } }, (err, out) => {
    if (err) return reject(err);
    resolve(JSON.parse(out.trim().split('\n').pop()));
  });
  });
}

async function run() {
  const url = 'http://127.0.0.1:' + srv.address().port;
  fs.writeFileSync(path.join(bot, 'utils', 'humanize.js'), buildShim({ url, key: pem(kp.publicKey), bundledVersion: '1.0.0' }));
  const call = (extra) => bootBot({ CHECK: '1', ...extra });

  // 1. nothing served: bot runs installed core, no crash
  let r = await call();
  assert.strictEqual(r.v, '1.0.0'); assert.ok(/could not check/.test(r.r)); assert.strictEqual(r.cmd, 'function');

  // 2. attacker with their own key and a valid hash: refused
  const evilCode = core.code + '\nconsole.log("PWNED");';
  served = { manifest: sign(evilCode, '9.9.9', evil.privateKey), code: evilCode };
  r = await call(); assert.ok(/signature did not verify/.test(r.r), r.r); assert.strictEqual(r.v, '1.0.0');
  assert.ok(!fs.existsSync(path.join(bot, 'database', 'micro', 'core.js')), 'nothing written');

  // 3. right key, but file swapped after signing: refused
  served = { manifest: sign(core.code, core.version, kp.privateKey), code: core.code + ' ' };
  r = await call(); assert.ok(/did not match the signed hash/.test(r.r)); assert.strictEqual(r.v, '1.0.0');

  // 4. auto-update off: pinned, never downloads
  served = { manifest: sign(core.code, core.version, kp.privateKey), code: core.code };
  r = await call({ MICRO_AUTOUPDATE: '0' }); assert.ok(/off/.test(r.r)); assert.strictEqual(r.st.enabled, false);
  assert.ok(!fs.existsSync(path.join(bot, 'database', 'micro', 'core.js')));

  // 5. good signed update: downloaded now, active after restart
  r = await call(); assert.ok(new RegExp('downloaded v' + core.version.replace(/\./g, '\\.')).test(r.r), r.r); assert.strictEqual(r.v, '1.0.0', 'old core keeps running until restart');
  r = await bootBot(); assert.strictEqual(r.v, core.version, 'new core after restart');
  r = await call(); assert.ok(/up to date/.test(r.r));

  // 6. downgrade attempt (older signed version): ignored
  const down = core.code.replace(/const VERSION = '[^']+'/, "const VERSION = '1.0.5'");
  served = { manifest: sign(down, '1.0.5', kp.privateKey), code: down };
  r = await call(); assert.ok(/up to date/.test(r.r)); assert.strictEqual(r.v, core.version);

  // 7. pinned bot ignores the downloaded core even after restart
  r = await bootBot({ MICRO_AUTOUPDATE: '0' }); assert.strictEqual(r.v, '1.0.0');

  // 8. tampered download on disk: falls back to the installed core
  fs.appendFileSync(path.join(bot, 'database', 'micro', 'core.js'), '\n//x');
  r = await bootBot(); assert.strictEqual(r.v, '1.0.0');

  // 9. a verified core that crashes the bot is dropped after 2 tries
  const bad = core.code.replace('Object.assign(__h, { command: __c })', 'null').replace(/core v[\d.]+/, 'core v1.5.0').replace(/const VERSION = '[^']+'/, "const VERSION = '1.5.0'");
  served = { manifest: sign(bad, '1.5.0', kp.privateKey), code: bad };
  await call(); // downloads it
  r = await bootBot(); assert.strictEqual(r.v, '1.0.0', 'bad core rejected at load, installed core used');

  // 9b. crash guard: 3 short-lived starts in a row park the new core for an hour, then it is tried again
  served = { manifest: sign(core.code, core.version, kp.privateKey), code: core.code };
  await call();
  const bootFile = path.join(bot, 'database', 'micro', 'boot.json');
  fs.writeFileSync(bootFile, JSON.stringify({ version: core.version, tries: 3, at: Date.now() }));
  r = await bootBot({}, true); assert.strictEqual(r.v, '1.0.0', 'parked');
  fs.writeFileSync(bootFile, JSON.stringify({ version: core.version, tries: 3, at: Date.now() - 2 * 3600 * 1000 }));
  r = await bootBot({}, true); assert.strictEqual(r.v, core.version, 'tried again after an hour');

  // 10. update keeps the owner's settings (same database folder)
  fs.mkdirSync(path.join(bot, 'database'), { recursive: true });
  fs.writeFileSync(path.join(bot, 'database', 'humanize.json'), '{"preset":"business"}');
  served = { manifest: sign(core.code, core.version, kp.privateKey), code: core.code };
  await call(); r = await bootBot();
  assert.strictEqual(r.v, core.version);
  assert.ok(fs.readFileSync(path.join(bot, 'database', 'humanize.json'), 'utf8').includes('business'));

  // 11. a non-https, non-local address is never contacted
  fs.writeFileSync(path.join(bot, 'utils', 'humanize.js'), buildShim({ url: 'http://evil.example', key: pem(kp.publicKey), bundledVersion: '1.0.0' }));
  fs.rmSync(path.join(bot, 'database', 'micro'), { recursive: true, force: true });
  r = await call(); assert.ok(/url not allowed/.test(r.r));
}
