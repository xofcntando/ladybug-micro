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
assert.ok(read('utils/humanize.js').includes('crypto.verify'), 'loader installed');
assert.ok(read('utils/humanize-core.js').includes('Ladybug Micro core v' + v), 'core installed');
assert.ok(read('utils/humanize.js').includes('https://microbug.ntando.bot.cd'), 'default service url');
assert.ok(!read('utils/humanize.js').includes('__MICRO_URL__') && !read('utils/humanize.js').includes('__PUBLIC_KEY__'), 'placeholders filled');
assert.ok(/Auto-update: on/.test(run('--check')));
assert.ok(/--url must be/.test((() => { try { run('--url', 'http://github.com/x'); } catch (e) { return String(e.stderr); } })()), 'github/non-https url refused');

// settings survive an upgrade (the installer never touches database/)
fs.mkdirSync(path.join(root, 'database'));
fs.writeFileSync(path.join(root, 'database', 'humanize.json'), '{"preset":"business"}');
fs.writeFileSync(path.join(root, 'utils', 'humanize.js'), "// old v1.1 full layer\nconst VERSION = '1.1.0';");
fs.rmSync(path.join(root, 'utils', 'humanize-core.js'));
assert.ok(/Old layout/.test(run('--check')), 'old install is recognised');
run();
assert.ok(read('utils/humanize.js').includes('crypto.verify'), 'upgrade replaces the old layer with the loader');
assert.strictEqual(read('database/humanize.json'), '{"preset":"business"}');

assert.ok(fs.existsSync(path.join(root, 'utils', 'micromenu.js')) && fs.existsSync(path.join(root, 'commands', 'general', 'micromenu.js')), 'premium menu installed');
run('--uninstall');
assert.ok(!fs.existsSync(path.join(root, 'utils', 'micromenu.js')) && !fs.existsSync(path.join(root, 'commands', 'general', 'micromenu.js')), 'premium menu removed on uninstall');
assert.ok(!read('handler.js').includes('humanize'));
assert.ok(!fs.existsSync(path.join(root, 'utils', 'humanize.js')) && !fs.existsSync(path.join(root, 'utils', 'humanize-core.js')));
console.log('installer: all tests passed');
