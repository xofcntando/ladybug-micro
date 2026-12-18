#!/usr/bin/env node
/**
 * Installs Ladybug Micro into a Ladybug Mini bot folder (the one with handler.js).
 * Usage: node install-into-ladybug-mini.js /path/to/Ladybug-Mini [--uninstall]
 * Safe to run twice. Backs up handler.js to handler.js.micro.bak first.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || '.');
const undo = process.argv.includes('--uninstall');
const handlerPath = path.join(root, 'handler.js');
if (!fs.existsSync(handlerPath)) { console.error('handler.js not found in ' + root); process.exit(1); }

const utils = path.join(root, 'utils', 'humanize.js');
const cmdDir = path.join(root, 'commands', 'owner');
const cmd = path.join(cmdDir, 'human.js');
let s = fs.readFileSync(handlerPath, 'utf8');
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

if (s.includes("require('./utils/humanize')")) { console.log('Already installed.'); }
else {
  fs.copyFileSync(handlerPath, handlerPath + '.micro.bak');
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
  fs.writeFileSync(handlerPath, s);
}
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
console.log('Ladybug Micro installed. Restart the bot, then send .human in WhatsApp (owner only).');
