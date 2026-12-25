#!/usr/bin/env node
/**
 * Installs Ladybug Micro into a Ladybug Mini bot folder (the one with handler.js).
 * Usage: node install-into-ladybug-mini.js /path/to/Ladybug-Mini [--uninstall | --check | --dry-run] [--url https://your-micro-service]
 *   (no flag)  install, or upgrade an older install in place. Settings in database/ are kept.
 *   --check    report whether it is installed and which version, change nothing
 *   --dry-run  show what would be patched, change nothing
 *   --url      the Micro service this bot checks for signed core updates (default below)
 * After this runs ONCE, future Micro upgrades reach the bot by themselves (signed, applied on restart).
 * Safe to run twice. Backs up handler.js to handler.js.micro.bak first.
 */
const fs = require('fs');
const path = require('path');
const { buildCore, buildShim, publicKey } = require('./scripts/build');

const root = path.resolve(process.argv[2] || '.');
const undo = process.argv.includes('--uninstall');
const check = process.argv.includes('--check');
const dry = process.argv.includes('--dry-run');
const urlIdx = process.argv.indexOf('--url');
const SERVICE_URL = (urlIdx > 0 && process.argv[urlIdx + 1]) || 'https://microbug.ntando.bot.cd';
if (!/^https:\/\/[^\s'`$\\]+$/.test(SERVICE_URL) || /github/i.test(SERVICE_URL)) { console.error('--url must be an https address of your Micro service (not GitHub).'); process.exit(1); }
const NEW_VERSION = buildCore().version;
const core = path.join(root, 'utils', 'humanize-core.js');
const updDir = path.join(root, 'database', 'micro');
const ver = (f) => { try { return (fs.readFileSync(f, 'utf8').match(/VERSION = '([^']+)'/) || [])[1] || null; } catch (_) { return null; } };
const handlerPath = path.join(root, 'handler.js');
if (!fs.existsSync(handlerPath)) { console.error('handler.js not found in ' + root); process.exit(1); }

const utils = path.join(root, 'utils', 'humanize.js');
const cmdDir = path.join(root, 'commands', 'owner');
const cmd = path.join(cmdDir, 'human.js');
let s = fs.readFileSync(handlerPath, 'utf8');
if (check) {
  const installed = fs.existsSync(utils) && s.includes("require('./utils/humanize')");
  if (!installed) { console.log('Ladybug Micro is not installed.'); process.exit(0); }
  const auto = fs.existsSync(core);
  const v = auto ? ver(core) : (ver(utils) || 'old (pre-1.1)');
  const got = ver(path.join(updDir, 'core.js'));
  console.log(`Ladybug Micro v${v} is installed (this package is v${NEW_VERSION}).` +
    (auto ? ` Auto-update: on${got && got !== v ? `, v${got} downloaded and waiting for a restart` : ''}.` : ' Old layout: run the installer once more to enable auto-update.'));
  process.exit(0);
}
const indexPath = path.join(root, 'index.js');
const MARK_LINE = "try { require('./utils/humanize').markSocket(sock); } catch (e) { console.error('[micro]', e.message); } // Ladybug Micro\n" +
  "      try { require('./utils/autopilot').install(sock); } catch (e) { console.error('[micro-autopilot]', e.message); } // Ladybug Micro autopilot";

if (undo) {
  s = s.replace(/\nconst humanize = require\('\.\/utils\/humanize'\);/, '')
       .replace(/\nconst microAutopilot = require\('\.\/utils\/autopilot'\);/, '')
       .replace(/\nconst microPlus = require\('\.\/utils\/plus'\);/, '')
       .replace(/\nconst microPremiumMark = require\('\.\/utils\/premiummark'\);/, '')
       .replace(/\nconst microMenu = require\('\.\/utils\/micromenu'\);/, '')
       .split('microMenu.pick(commandName, command).execute(').join('command.execute(')
       .replace(/await microAutopilot\.run\(sock, msg, commandName, (?:async )?\(\) => (command\.execute\(sock, msg, args, \{[\s\S]*?\n    \})\), \{ from(?:, sender)? \}\);/, 'await $1;')
       .replace('sock = microPremiumMark.wrap(sock); sock = brandSocket(microPlus.wrap(humanize.humanizeSocket(sock), sock));', 'sock = brandSocket(sock);')
       .replace('sock = brandSocket(microPlus.wrap(humanize.humanizeSocket(sock), sock));', 'sock = brandSocket(sock);')
       .replace('sock = brandSocket(humanize.humanizeSocket(sock));', 'sock = brandSocket(sock);')
       .replace('microPlus.onIncoming(sock, msg,', 'humanize.onIncoming(sock, msg,')
       .replace(/\n[ \t]*\/\/ Ladybug Micro:[^\n]*\n[ \t]*if \(humanize\.onIncoming\([^\n]*\) === false\) return;(?=\n)/, '')
       .replace('config.autoTyping && !humanize.isEnabled()', 'config.autoTyping');
  fs.writeFileSync(handlerPath, s);
  if (fs.existsSync(indexPath)) {
    let ix = fs.readFileSync(indexPath, 'utf8');
    ix = ix.replace(/\n[^\n]*\/\/ Ladybug Micro(?=\n)/g, '').replace(/\n[^\n]*\/\/ Ladybug Micro autopilot(?=\n)/g, '');
    fs.writeFileSync(indexPath, ix);
  }
  [utils, core, cmd, path.join(root, 'utils', 'autopilot.js'), path.join(root, 'utils', 'plus.js'), path.join(cmdDir, 'micro.js'), path.join(root, 'utils', 'premiummark.js'), path.join(root, 'utils', 'microstatus.js'), path.join(root, 'utils', 'micromenu.js'), path.join(root, 'commands', 'general', 'micromenu.js')].forEach((f) => fs.rmSync(f, { force: true }));
  fs.rmSync(updDir, { recursive: true, force: true });
  console.log('Ladybug Micro removed.'); process.exit(0);
}

if (s.includes("require('./utils/humanize')")) {
  console.log('handler.js already patched, upgrading the layer files.');
  if (!s.includes("require('./utils/plus')")) s = s.replace("const humanize = require('./utils/humanize');", "const humanize = require('./utils/humanize');\nconst microPlus = require('./utils/plus');");
  if (!s.includes("require('./utils/premiummark')")) s = s.replace("const humanize = require('./utils/humanize');", "const humanize = require('./utils/humanize');\nconst microPremiumMark = require('./utils/premiummark');");
  if (!s.includes("require('./utils/micromenu')")) s = s.replace("const humanize = require('./utils/humanize');", "const humanize = require('./utils/humanize');\nconst microMenu = require('./utils/micromenu');");
  s = s.replace('sock = brandSocket(humanize.humanizeSocket(sock));', 'sock = microPremiumMark.wrap(sock); sock = brandSocket(microPlus.wrap(humanize.humanizeSocket(sock), sock));');
  if (!s.includes('microPremiumMark.wrap(sock)')) s = s.replace('sock = brandSocket(microPlus.wrap(humanize.humanizeSocket(sock), sock));', 'sock = microPremiumMark.wrap(sock); sock = brandSocket(microPlus.wrap(humanize.humanizeSocket(sock), sock));');
  // .menu replacement hook (v2.5): older handlers call command.execute straight inside the autopilot wrapper
  s = s.replace(/(microAutopilot\.run\(sock, msg, commandName, (?:async )?\(\) => )command\.execute\(/, '$1microMenu.pick(commandName, command).execute(');
  s = s.replace('humanize.onIncoming(sock, msg,', 'microPlus.onIncoming(sock, msg,');
  fs.writeFileSync(handlerPath, s);
}
else {
  const edits = [
    [/(const \{[^}]*brandSocket[^}]*\} = require\('\.\/utils\/brandReply'\);)/, "$1\nconst humanize = require('./utils/humanize');\nconst microAutopilot = require('./utils/autopilot');\nconst microPlus = require('./utils/plus');\nconst microPremiumMark = require('./utils/premiummark');\nconst microMenu = require('./utils/micromenu');", 'brandReply import'],
    [/sock = brandSocket\(sock\);/, 'sock = microPremiumMark.wrap(sock); sock = brandSocket(microPlus.wrap(humanize.humanizeSocket(sock), sock));', 'socket wrap'],
    [/(\n[ \t]*)(\/\/ Auto-typing\n[ \t]*if \(config\.autoTyping\) \{)/, "$1// Ladybug Micro: read receipt + typing while the command works$1if (microPlus.onIncoming(sock, msg, { sender, isOwner: isOwner(sender) }) === false) return;$1$2", 'command hook'],
    [/if \(config\.autoTyping\) \{/, 'if (config.autoTyping && !humanize.isEnabled()) {', 'autoTyping guard'],
  ];
  // Self-healing command watchdog (optional: older handler layouts may differ).
  const execRe = /await command\.execute\(sock, msg, args, (\{[\s\S]*?\n    \})\);/;
  if (execRe.test(s)) edits.push([execRe, 'await microAutopilot.run(sock, msg, commandName, async () => microMenu.pick(commandName, command).execute(sock, msg, args, $1), { from, sender });', 'autopilot command wrapper']);
  for (const [re, rep, name] of edits) {
    if (!re.test(s)) { console.error('Could not patch: ' + name + ' (handler.js differs). Nothing changed.'); process.exit(2); }
    s = s.replace(re, rep);
  }
  if (dry) { console.log('Dry run: handler.js can be patched cleanly (4 edits). Nothing written.'); process.exit(0); }
  fs.copyFileSync(handlerPath, handlerPath + '.micro.bak');
  fs.writeFileSync(handlerPath, s);
}
if (dry) { console.log('Dry run: already patched, would refresh utils/humanize.js and commands/owner/human.js. Nothing written.'); process.exit(0); }
// index.js: mark every message from every code path, not just commands
if (fs.existsSync(indexPath)) {
  let ix = fs.readFileSync(indexPath, 'utf8');
  if (!ix.includes('// Ladybug Micro')) {
    const re = /(\n[ \t]*)(sock\.rawGroupMetadata = [^\n]*)/;
    if (re.test(ix)) {
      fs.copyFileSync(indexPath, indexPath + '.micro.bak');
      fs.writeFileSync(indexPath, ix.replace(re, `$1$2$1${MARK_LINE}`));
    } else console.warn('index.js not patched (rawGroupMetadata line not found): watermark will only cover commands.');
  }
}
// The old brand card linked to the owner's GitHub repo. Point it at the micro site instead.
const brandPath = path.join(root, 'utils', 'brandReply.js');
if (fs.existsSync(brandPath)) {
  const br = fs.readFileSync(brandPath, 'utf8');
  const fixed = br.replace(/(const BRAND_URL = )'https?:\/\/[^']*github[^']*'/i, "$1'https://microbug.ntando.bot.cd/'");
  if (fixed !== br) { fs.copyFileSync(brandPath, brandPath + '.micro.bak'); fs.writeFileSync(brandPath, fixed); console.log('Brand card no longer links to GitHub.'); }
}
fs.mkdirSync(path.dirname(utils), { recursive: true });
fs.mkdirSync(cmdDir, { recursive: true });
const built = buildCore();
fs.writeFileSync(core, built.code);   // the core that ships with this install (fallback and starting point)
fs.copyFileSync(path.join(__dirname, 'src', 'autopilot.js'), path.join(root, 'utils', 'autopilot.js'));
fs.writeFileSync(utils, buildShim({ url: SERVICE_URL, key: publicKey(), bundledVersion: built.version }));
fs.rmSync(updDir, { recursive: true, force: true }); // a fresh install starts from its own core; newer signed ones are fetched again
fs.copyFileSync(path.join(__dirname, 'bot', 'human.js'), cmd);
fs.copyFileSync(path.join(__dirname, 'src', 'plus.js'), path.join(root, 'utils', 'plus.js'));
fs.copyFileSync(path.join(__dirname, 'src', 'premiummark.js'), path.join(root, 'utils', 'premiummark.js'));
fs.copyFileSync(path.join(__dirname, 'bot', 'micro.js'), path.join(cmdDir, 'micro.js'));
fs.copyFileSync(path.join(__dirname, 'bot', 'microstatus.js'), path.join(root, 'utils', 'microstatus.js'));
fs.copyFileSync(path.join(__dirname, 'src', 'report.js'), path.join(root, 'utils', 'report.js'));
// Premium menu: the builder lives in utils/, the .micromenu command next to the bot's other general commands.
fs.copyFileSync(path.join(__dirname, 'src', 'menu.js'), path.join(root, 'utils', 'micromenu.js'));
fs.mkdirSync(path.join(root, 'commands', 'general'), { recursive: true });
fs.copyFileSync(path.join(__dirname, 'bot', 'micromenu.js'), path.join(root, 'commands', 'general', 'micromenu.js'));
console.log(`Ladybug Micro v${built.version} installed (auto-update from ${SERVICE_URL}). Restart the bot, then send .human in WhatsApp (owner only).\nFrom now on Micro upgrades arrive by themselves (signed, applied on restart). Pin a bot with MICRO_AUTOUPDATE=0.\nBusiness or bank bot? Send: .human preset business   or   .human preset regulated`);
