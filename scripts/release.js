#!/usr/bin/env node
/**
 * Publish a new Micro core to every installed bot.
 *   MICRO_SIGNING_KEY=<base64 of the private PEM> node scripts/release.js
 * Writes public/updates/core.js and public/updates/manifest.json (signed). Commit and deploy them;
 * bots pick them up from the Micro service within hours, and start them on their next restart.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { buildCore, sign, publicKey, root } = require('./build');
const b64 = process.env.MICRO_SIGNING_KEY;
if (!b64) { console.error('Set MICRO_SIGNING_KEY (base64 of the private key PEM).'); process.exit(1); }
const priv = crypto.createPrivateKey(Buffer.from(b64, 'base64').toString('utf8'));
const { version, code } = buildCore();
const manifest = sign(code, version, priv);
const env = JSON.parse(manifest);
if (!crypto.verify(null, Buffer.from(env.payload), publicKey(), Buffer.from(env.sig, 'base64'))) { console.error('Signing key does not match keys/update.pub'); process.exit(1); }
const dir = path.join(root, 'public', 'updates');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'core.js'), code);
fs.writeFileSync(path.join(dir, 'manifest.json'), manifest);
console.log(`Released Micro core v${version} (${Buffer.byteLength(code)} bytes), signed.`);
