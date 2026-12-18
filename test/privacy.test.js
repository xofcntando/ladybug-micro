/**
 * Privacy contract: the code that runs INSIDE the bot never reads your code, never contacts
 * GitHub, and never makes a network call. This test fails the build if that ever changes.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const files = ['src/humanize.js', 'src/adapters.js', 'bot/human.js', 'public/micro-widget.js'].map((f) => path.join(__dirname, '..', f));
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
console.log('privacy: all tests passed');
