/**
 * Privacy contract: the code that runs INSIDE the bot never reads your code, never contacts
 * GitHub, and never makes a network call. This test fails the build if that ever changes.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const files = ['src/humanize.js', 'src/adapters.js', 'src/command.js', 'bot/human.js', 'public/micro-widget.js'].map((f) => path.join(__dirname, '..', f));
const FORBIDDEN = [
  [/require\(['"](https?|net|tls|dns|dgram|child_process|worker_threads|cluster|vm|os)['"]\)/, 'network or process module'],
  [/\bfetch\s*\(/, 'fetch call'],
  [/XMLHttpRequest|WebSocket|sendBeacon/, 'browser network API'],
  [/\beval\s*\(|new Function\(/, 'dynamic code'],
  [/readdirSync|readdir\(|opendirSync|globSync/, 'directory scanning'],
  [/readFileSync\((?!FILE)/, 'file read other than its own settings file'],
  [/process\.env\.(?!LADYBUG_HUMANIZE|MICRO_DATA_DIR)/, 'environment read other than its own switches'],
];
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  for (const [re, why] of FORBIDDEN) assert.ok(!re.test(src), path.basename(f) + ': ' + why);
  const hits = src.match(/https?:\/\/[^'"\s)]*github[^'"\s)]*/gi) || [];
  assert.deepStrictEqual(hits, [], path.basename(f) + ': links to GitHub');
}

// The generated core that ships to bots is held to the same contract.
const { buildCore } = require('../scripts/build');
{
  const src = buildCore().code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  for (const [re, why] of FORBIDDEN) assert.ok(!re.test(src), 'core bundle: ' + why);
}

// The loader is the ONLY file allowed on the network. Narrow, auditable rules.
{
  const raw = fs.readFileSync(path.join(__dirname, '..', 'src', 'shim.js'), 'utf8');
  const src = raw.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const bad = [
    [/require\(['"](net|tls|dns|dgram|child_process|worker_threads|cluster|vm|os)['"]\)/, 'module the loader has no need for'],
    [/\beval\s*\(|new Function\(|new vm\./, 'dynamic code'],
    [/readdirSync|readdir\(|opendirSync|globSync/, 'directory scanning'],
    [/readFileSync\((?!MANIFEST_FILE|CORE_FILE|BOOT_FILE|file\b)/, 'file read other than its own update files'],
    [/process\.env\.(?!LADYBUG_HUMANIZE|MICRO_DATA_DIR|MICRO_URL|MICRO_AUTOUPDATE)/, 'environment read other than its own switches'],
    [/github/i, 'mentions GitHub'],
    [/followRedirect|\.headers\.location|statusCode\s*(===?|>=?)\s*30/, 'follows redirects'],
  ];
  for (const [re, why] of bad) assert.ok(!re.test(src), 'shim: ' + why);
  const urls = (src.match(/https?:\/\/[^'"`\s)]+/g) || []).filter((u) => !/^https?:\/\/(__MICRO_URL__)?$/.test(u));
  assert.deepStrictEqual(urls, [], 'shim: hard-coded URLs ' + urls);
  assert.ok(/crypto\.verify\(/.test(src), 'shim: must verify signatures');
  assert.ok(src.indexOf('crypto.verify(') < src.indexOf('require(CORE_FILE)'), 'shim: verify before load');
  assert.ok(/sha\(code\) !== p\.files\.core\.sha256/.test(src), 'shim: must check the signed hash');
}
console.log('privacy: all tests passed');
