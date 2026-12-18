#!/usr/bin/env node
/**
 * Installs Ladybug Micro into a Ladybug Mini bot folder (the one with handler.js).
 * Usage: node install-into-ladybug-mini.js /path/to/Ladybug-Mini [--uninstall | --check | --dry-run]
 *   (no flag)  install, or upgrade an older install in place. Settings in database/ are kept.
 *   --check    report whether it is installed and which version, change nothing
 *   --dry-run  show what would be patched, change nothing
 * Safe to run twice. Backs up handler.js to handler.js.micro.bak first.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || '.');
const undo = process.argv.includes('--uninstall');
const check = process.argv.includes('--check');
const dry = process.argv.includes('--dry-run');
const NEW_VERSION = (fs.readFileSync(path.join(__dirname, 'src', 'humanize.js'), 'utf8').match(/const VERSION = '([^']+)'/) || [])[1] || '?';
const handlerPath = path.join(root, 'handler.js');
if (!fs.existsSync(handlerPath)) { console.error('handler.js not found in ' + root); process.exit(1); }

const utils = path.join(root, 'utils', 'humanize.js');
const cmdDir = path.join(root, 'commands', 'owner');
const cmd = path.join(cmdDir, 'human.js');
let s = fs.readFileSync(handlerPath, 'utf8');
if (check) {
  const installed = fs.existsSync(utils) && s.includes("require('./utils/humanize')");
  const v = installed ? ((fs.readFileSync(utils, 'utf8').match(/const VERSION = '([^']+)'/) || [])[1] || 'old (pre-1.1)') : null;
  console.log(installed ? `Ladybug Micro v${v} is installed (this package is v${NEW_VERSION}).` : 'Ladybug Micro is not installed.');
  process.exit(0);
}
const indexPath = path.join(root, 'index.js');
const MARK_LINE = "try { require('./utils/humanize').markSocket(sock); } catch (e) { console.error('[micro]', e.message); } // Ladybug Micro";

if (undo) {
  s = s.replace(/\nconst humanize = require\('\.\/utils\/humanize'\);/, '')
       .replace('sock = brandSocket(humanize.humanizeSocket(sock));', 'sock = brandSocket(sock);')
       .replace(/\n[ \t]*\/\/ Ladybug Micro:[^\n]*\n[ \t]*if \(humanize\.onIncoming\([^\n]*\) === false\) return;(?=\n)/, '')
       .replace('config.autoTyping && !humanize.isEnabled()', 'config.autoTyping');
  fs.writeFileSync(handlerPath, s);
  if (fs.existsSync(indexPath)) fs.writeFileSync(indexPath, fs.readFileSync(indexPath, 'utf8').replace(/\n[^\n]*\/\/ Ladybug Micro(?=\n)/, ''));
  [utils, cmd].forEach((f) => fs.rmSync(f, { force: true }));
  console.log('Ladybug Micro removed.'); process.exit(0);
}

if (s.includes("require('./utils/humanize')")) { console.log('handler.js already patched, upgrading the layer files.'); }
else {
  const edits = [
    [/(const \{[^}]*brandSocket[^}]*\} = require\('\.\/utils\/brandReply'\);)/, "$1\nconst humanize = require('./utils/humanize');", 'brandReply import'],
    [/sock = brandSocket\(sock\);/, 'sock = brandSocket(humanize.humanizeSocket(sock));', 'socket wrap'],
    [/(\n[ \t]*)(\/\/ Auto-typing\n[ \t]*if \(config\.autoTyping\) \{)/, "$1// Ladybug Micro: read receipt + typing while the command works$1if (humanize.onIncoming(sock, msg, { sender, isOwner: isOwner(sender) }) === false) return;$1$2", 'command hook'],
    [/if \(config\.autoTyping\) \{/, 'if (config.autoTyping && !humanize.isEnabled()) {', 'autoTyping guard'],
  ];
  for (const [re, rep, name] of edits) {
    if (!re.test(s)) { console.error('Could not patch: ' + name + ' (handler.js differs). Nothing changed.'); fs.rmSync(handlerPath + '.micro.bak'); process.exit(2); }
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
let src = fs.readFileSync(path.join(__dirname, 'src', 'humanize.js'), 'utf8')
  .replace("process.env.MICRO_DATA_DIR || path.join(__dirname, '../data')", "path.join(__dirname, '../database')");
fs.writeFileSync(utils, src);
fs.copyFileSync(path.join(__dirname, 'bot', 'human.js'), cmd);
console.log(`Ladybug Micro v${NEW_VERSION} installed. Restart the bot, then send .human in WhatsApp (owner only).\nBusiness or bank bot? Send: .human preset business   or   .human preset regulated`);
