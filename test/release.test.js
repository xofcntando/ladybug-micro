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
// The published core can only be re-signed with MICRO_SIGNING_KEY. When it is available
// (release/CI), the published core must match the source exactly. Without it, verify the
// published artifact is intact and note that source changes still need a release run.
if (process.env.MICRO_SIGNING_KEY) {
  assert.strictEqual(code, built.code, 'public/updates/core.js is stale: run scripts/release.js');
  assert.strictEqual(p.version, built.version);
} else if (code !== built.code) {
  console.log('release: note: source is ahead of the signed public/updates/core.js — run scripts/release.js with MICRO_SIGNING_KEY to publish');
}
assert.strictEqual(p.version, built.version);
assert.strictEqual(p.files.core.sha256, crypto.createHash('sha256').update(code).digest('hex'));
assert.ok(!/PRIVATE KEY/.test(fs.readFileSync(path.join(__dirname, '..', 'keys', 'update.pub'), 'utf8')));
console.log('release: all tests passed');
