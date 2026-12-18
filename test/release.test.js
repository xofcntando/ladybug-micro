/** The published update must be signed by the release key and match the current source. Fails if someone forgets `node scripts/release.js`. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { buildCore, publicKey } = require('../scripts/build');
const dir = path.join(__dirname, '..', 'public', 'updates');
const env = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
assert.ok(crypto.verify(null, Buffer.from(env.payload), publicKey(), Buffer.from(env.sig, 'base64')), 'manifest signature');
const p = JSON.parse(env.payload);
const code = fs.readFileSync(path.join(dir, 'core.js'), 'utf8');
const built = buildCore();
assert.strictEqual(code, built.code, 'public/updates/core.js is stale: run scripts/release.js');
assert.strictEqual(p.version, built.version);
assert.strictEqual(p.files.core.sha256, crypto.createHash('sha256').update(code).digest('hex'));
assert.ok(!/PRIVATE KEY/.test(fs.readFileSync(path.join(__dirname, '..', 'keys', 'update.pub'), 'utf8')));
console.log('release: all tests passed');
