process.env.MICRO_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/menu-');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const menu = require('../src/menu');
const pm = require('../src/premiummark');

// a fake bot folder, parsed from disk like the real one
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cmds-'));
const add = (cat, name, extra) => { fs.mkdirSync(path.join(root, cat), { recursive: true }); fs.writeFileSync(path.join(root, cat, name + '.js'), `module.exports = { name: '${name}', ${extra} };`); };
add('general', 'ping', "aliases: ['p'], description: 'Check bot response time'");
add('general', 'help', "description: 'Show help'");
add('fun', 'joke', "description: 'Get a random joke that is far too long to fit on one single line of a phone'");
add('admin', 'kick', "description: 'Kick a member', ownerOnly: false");
add('owner', 'eval', "description: 'Run code', ownerOnly: true");
add('ai', 'gpt', "description: 'Ask the AI'");
fs.writeFileSync(path.join(root, 'general', 'notes.txt'), 'ignored');
const cmds = menu.parseDir(root);
assert.strictEqual(cmds.length, 6);
assert.deepStrictEqual(cmds.find((c) => c.name === 'ping').aliases, ['p']);
assert.ok(cmds.find((c) => c.name === 'eval').ownerOnly);

const cfg = pm.theme('ntandomods');
const now = new Date('2026-12-25T11:20:00');
const base = { commands: cmds, cfg, now, user: 'Nthando *x*' };

// default: ONE message with every command and its FULL description
const dflt = menu.build({ ...base });
assert.strictEqual(dflt.kind, 'all');
assert.strictEqual(dflt.pages.length, 1, 'the default menu is a single message');
assert.ok(dflt.pages[0].includes('Get a random joke that is far too long to fit on one single line of a phone'), 'descriptions are never cut');
assert.ok(!dflt.pages[0].includes('\u2026'), 'no ellipsis anywhere');
for (const n of ['ping', 'help', 'joke', 'kick', 'gpt']) assert.ok(dflt.pages[0].includes('.' + n), n + ' is in the one message');
assert.ok(!dflt.pages[0].includes('.eval'), 'owner commands hidden from users');
// categories: the short list
const ov = menu.build({ ...base, query: 'categories' });
assert.strictEqual(ov.kind, 'overview');
assert.ok(ov.pages[0].includes('5 commands'), 'owner commands are not counted for users');
assert.ok(!/Owner/.test(ov.pages[0]));
assert.ok(ov.pages[0].indexOf('General') < ov.pages[0].indexOf('Admin'), 'categories follow the house order');
assert.ok(/\bAI\b/.test(ov.pages[0]), 'short names are upper case');
assert.ok(!ov.pages[0].includes('*x*'), 'user names cannot inject formatting');
assert.ok(menu.build({ ...base, isOwner: true, query: 'categories' }).pages[0].includes('Owner'), 'owners see the owner section');

// category: exact, prefix, long descriptions are shortened to the screen
const fun = menu.build({ ...base, query: 'fun' });
assert.strictEqual(fun.kind, 'category');
assert.ok(fun.pages[0].includes('.joke') && fun.pages[0].includes('far too long to fit on one single line of a phone') && !fun.pages[0].includes('\u2026'));
assert.strictEqual(menu.build({ ...base, query: 'adm' }).category, 'admin', 'prefix match');

// v3 design: numbered overview, `.menu <number>` opens a section, open-ended blocks without side walls
assert.ok(/`01` .*General/.test(ov.pages[0]) && ov.pages[0].includes('\u250f\u2501') && ov.pages[0].includes('\u2517'), 'numbered overview in open blocks');
const byNum = menu.build({ ...base, query: '3' });
assert.strictEqual(byNum.kind, 'category');
assert.strictEqual(byNum.category, menu.build({ ...base, query: 'categories' }).pages[0].match(/`03` \S+ (\w+)/)[1].toLowerCase());
assert.ok(menu.build({ ...base, query: '1' }).pages[0].includes('next:'), 'sections point to the next one');
assert.ok(dflt.pages[0].includes('\n   Check bot response time'), 'description sits under the command');
assert.ok(!/^\u2503/m.test(dflt.pages[0]), 'no side walls');

// search by name, alias and description; typos fall back to search
assert.strictEqual(menu.build({ ...base, query: 'search ping' }).count, 1);
assert.ok(menu.build({ ...base, query: 'search p' }).pages[0].includes('.ping'));
assert.ok(menu.build({ ...base, query: 'kick' }).pages[0].includes('.kick'));
assert.ok(menu.build({ ...base, query: 'search zzzz' }).pages[0].includes('No command matches'));
assert.strictEqual(menu.build({ ...base, query: 'search zzzz' }).count, 0);

// all: even 160 commands stay ONE message (WhatsApp takes ~65k characters)
const many = menu.fromList(Array.from({ length: 160 }, (_, i) => ({ name: 'cmd' + i, category: 'cat' + (i % 8), description: 'Does thing number ' + i + ' for people' })));
const all = menu.build({ ...base, commands: many, query: 'all' });
assert.strictEqual(all.pages.length, 1, 'no spam: one message');
assert.ok(all.pages[0].length < 50000, 'under the single-message limit');
assert.strictEqual(all.pages.join('\n').match(/\.cmd\d+\b/g).length, 160, 'every command appears exactly once');

// every theme, every page: nothing wider than the budget, no long rulers
for (const t of Object.keys(pm.THEMES)) {
  for (const q of ['', 'fun', 'all', 'search a']) {
    const out = menu.build({ ...base, cfg: pm.theme(t), commands: many, query: q });
    for (const pg of out.pages) for (const ln of pg.split('\n')) assert.ok(!/[\u2500\u2550]{19,}/.test(ln), `${t}/${q || 'default'} has a long ruler`);
    for (const pg of out.pages) assert.strictEqual(pm.autofit(pg, 18), pg, `${t}/${q} is already fitted`);
  }
}

// the real bundled index builds too
const real = menu.fromList(require('../public/commands.json'));
const r = menu.build({ commands: real, cfg, now });
assert.ok(r.count > 100 && r.pages[0].includes('CATEGORIES'.slice(0, 3)) || r.pages[0].length > 200);

// bot command end to end (utils path is resolved relative to commands/general)
const bot = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-'));
fs.cpSync(root, path.join(bot, 'commands'), { recursive: true });
fs.mkdirSync(path.join(bot, 'utils'), { recursive: true });
fs.copyFileSync(path.join(__dirname, '..', 'src', 'menu.js'), path.join(bot, 'utils', 'micromenu.js'));
fs.copyFileSync(path.join(__dirname, '..', 'src', 'premiummark.js'), path.join(bot, 'utils', 'premiummark.js'));
fs.copyFileSync(path.join(__dirname, '..', 'src', 'humanize.js'), path.join(bot, 'utils', 'humanize.js'));
fs.copyFileSync(path.join(__dirname, '..', 'src', 'guard.js'), path.join(bot, 'utils', 'guard.js'));
fs.mkdirSync(path.join(bot, 'commands', 'general'), { recursive: true });
fs.copyFileSync(path.join(__dirname, '..', 'bot', 'micromenu.js'), path.join(bot, 'commands', 'general', 'micromenu.js'));
const cmd = require(path.join(bot, 'commands', 'general', 'micromenu.js'));
(async () => {
  const sent = [];
  await cmd.execute({}, { pushName: 'Ntando', key: { remoteJid: 'a@s.whatsapp.net' } }, [], { reply: async (t) => sent.push(t) });
  assert.strictEqual(sent.length, 1);
  assert.ok(sent[0].includes('6 commands') && !sent[0].includes('*LADYBUG MINI*\n') && sent[0].includes('Ntando'));
  await cmd.execute({}, { key: {} }, ['search', 'ping'], { reply: async (t) => sent.push(t) });
  assert.ok(sent[1].includes('.ping'));
  assert.strictEqual(cmd.name, 'micromenu');

  // ---- replacing the bot's own .menu
  const botMenu = require(path.join(bot, 'utils', 'micromenu.js'));
  const orig = { name: 'menu', aliases: ['m'], execute: async (sk, m, a, e) => e.reply('ORIGINAL MENU') };
  const on = { menuReplace: true };
  assert.strictEqual(botMenu.pick('menu', orig, {}), orig, 'off by default: the original menu runs');
  assert.strictEqual(botMenu.pick('menu', orig, { menuReplace: false }), orig);
  assert.strictEqual(botMenu.pick('ping', { name: 'ping', execute() {} }, on).name, 'ping', 'other commands untouched');
  const swapped = botMenu.pick('menu', orig, on);
  assert.notStrictEqual(swapped, orig);
  const out2 = [];
  await swapped.execute({}, { pushName: 'Ntando', key: {} }, ['fun'], { reply: async (t) => out2.push(t) });
  assert.ok(out2[0].includes('.joke') && !out2[0].includes('ORIGINAL'), 'premium menu answers .menu');
  assert.ok(out2[0].includes('`.menu`'), 'hints say .menu, not .micromenu');
  const viaAlias = botMenu.pick('m', orig, on);
  assert.notStrictEqual(viaAlias, orig, 'aliases of the bot menu are replaced too');
  assert.strictEqual(botMenu.pick('menu', { name: 'micromenu', execute() {} }, on).name, 'micromenu', 'never swaps itself');
  assert.strictEqual(botMenu.pick('help', orig2(), on).name, 'helpcmd');
  function orig2() { return { name: 'helpcmd', execute() {} }; }
  assert.notStrictEqual(botMenu.pick('help', { name: 'helpcmd', execute() {} }, { ...on, menuNames: ['menu', 'help'] }).execute, undefined);
  assert.strictEqual(botMenu.namesOf({ menuNames: ['.Menu', ' HELP ', ''] }).join(), 'menu,help');
  // a crashing premium menu falls back to the original one
  const real = fs.readFileSync(path.join(bot, 'commands', 'general', 'micromenu.js'), 'utf8');
  fs.writeFileSync(path.join(bot, 'commands', 'general', 'micromenu.js'), "module.exports = { name: 'micromenu', execute: async () => { throw new Error('boom'); } };");
  delete require.cache[require.resolve(path.join(bot, 'commands', 'general', 'micromenu.js'))];
  const out3 = [];
  await botMenu.pick('menu', orig, on).execute({}, { key: {} }, [], { reply: async (t) => out3.push(t) });
  assert.deepStrictEqual(out3, ['ORIGINAL MENU'], 'failure falls back to the original menu');
  fs.writeFileSync(path.join(bot, 'commands', 'general', 'micromenu.js'), real);

  // ---- the installer wires it into a handler and removes it again
  const { execFileSync } = require('child_process');
  const inst = path.join(__dirname, '..', 'install-into-ladybug-mini.js');
  const hroot = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-'));
  fs.mkdirSync(path.join(hroot, 'utils'));
  fs.writeFileSync(path.join(hroot, 'handler.js'), `const { brandSocket } = require('./utils/brandReply');
async function run(sock, msg, sender, commandName, command, args, from) {
  sock = brandSocket(sock);
  // Auto-typing
  if (config.autoTyping) {
    go();
  }
  await command.execute(sock, msg, args, {
      reply: r
    });
}\n`);
  execFileSync('node', [inst, hroot], { encoding: 'utf8' });
  const hd = fs.readFileSync(path.join(hroot, 'handler.js'), 'utf8');
  assert.ok(hd.includes("const microMenu = require('./utils/micromenu');"), 'menu helper imported');
  assert.ok(hd.includes('microMenu.pick(commandName, command).execute(sock, msg, args,'), 'commands go through pick()');
  execFileSync('node', [inst, hroot], { encoding: 'utf8' }); // upgrade is idempotent
  const hd2 = fs.readFileSync(path.join(hroot, 'handler.js'), 'utf8');
  assert.strictEqual((hd2.match(/microMenu\.pick/g) || []).length, 1);
  assert.strictEqual((hd2.match(/microPremiumMark\.wrap\(sock\)/g) || []).length, 1, 'no double wrap on upgrade');
  // an older install without the hook gets it on upgrade
  fs.writeFileSync(path.join(hroot, 'handler.js'), hd2.replace("\nconst microMenu = require('./utils/micromenu');", '').replace('microMenu.pick(commandName, command).execute(', 'command.execute('));
  execFileSync('node', [inst, hroot], { encoding: 'utf8' });
  assert.ok(fs.readFileSync(path.join(hroot, 'handler.js'), 'utf8').includes('microMenu.pick('), 'older installs are upgraded');
  execFileSync('node', [inst, hroot, '--uninstall'], { encoding: 'utf8' });
  const hd3 = fs.readFileSync(path.join(hroot, 'handler.js'), 'utf8');
  assert.ok(!/micro|humanize/i.test(hd3), 'uninstall leaves no trace: ' + hd3.match(/.*(micro|humanize).*/i));
  assert.ok(hd3.includes('await command.execute(sock, msg, args, {'));
  console.log('menu: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
