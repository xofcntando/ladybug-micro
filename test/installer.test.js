const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-'));
fs.mkdirSync(path.join(root, 'utils'));
const handler = `const { brandSocket } = require('./utils/brandReply');
async function run(sock, msg, sender) {
  sock = brandSocket(sock);
  // Auto-typing
  if (config.autoTyping) {
    go();
  }
}\n`;
fs.writeFileSync(path.join(root, 'handler.js'), handler);
const inst = path.join(__dirname, '..', 'install-into-ladybug-mini.js');
const run = (...a) => execFileSync('node', [inst, root, ...a], { encoding: 'utf8' });
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

assert.ok(/not installed/i.test(run('--check')));
const before = read('handler.js');
run('--dry-run');
assert.strictEqual(read('handler.js'), before, 'dry run changes nothing');
assert.ok(!fs.existsSync(path.join(root, 'utils', 'humanize.js')));

run();
assert.ok(read('handler.js').includes("require('./utils/humanize')"));
assert.ok(fs.existsSync(path.join(root, 'commands', 'owner', 'human.js')));
const v = require('../src/humanize').VERSION;
assert.ok(new RegExp('v' + v.replace(/\./g, '\\.')).test(run('--check')), 'check reports the installed version');
assert.ok(read('utils/humanize.js').includes("path.join(__dirname, '../database')"), 'data goes to the bot database folder');

// settings survive an upgrade (the installer never touches database/)
fs.mkdirSync(path.join(root, 'database'));
fs.writeFileSync(path.join(root, 'database', 'humanize.json'), '{"preset":"business"}');
fs.writeFileSync(path.join(root, 'utils', 'humanize.js'), '// old version');
run();
assert.ok(read('utils/humanize.js').includes('VERSION'), 'upgrade replaces the layer');
assert.strictEqual(read('database/humanize.json'), '{"preset":"business"}');

run('--uninstall');
assert.ok(!read('handler.js').includes('humanize'));
assert.ok(!fs.existsSync(path.join(root, 'utils', 'humanize.js')));
console.log('installer: all tests passed');
