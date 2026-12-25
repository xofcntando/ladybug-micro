/**
 * .micromenu - the Ladybug Micro premium menu (everyone).
 *   .micromenu                  the full menu in ONE message (every command, full descriptions)
 *   .micromenu categories       just the category list
 *   .micromenu <category>       one section (prefixes work: .micromenu adm)
 *   .micromenu search <word>    find a command by name, alias or description
 * With `.micro menu on` it also answers to the bot's own .menu (see utils/micromenu.js pick()).
 * Built from the bot's real commands/ folder, styled by the Micro watermark theme (.micro mark theme ...)
 * and fitted to the screen. Owner-only sections are hidden from everyone else.
 */
const path = require('path');
let menu; try { menu = require('../../utils/micromenu'); } catch (_) { menu = null; }
let h; try { h = require('../../utils/humanize'); } catch (_) { h = null; }

let cache = { at: 0, list: [] };
function commandList() {
  if (Date.now() - cache.at < 10 * 60 * 1000 && cache.list.length) return cache.list;
  const roots = [path.join(__dirname, '..'), path.join(process.cwd(), 'commands')];
  for (const r of roots) {
    const list = menu.parseDir(r);
    if (list.length) { cache = { at: Date.now(), list }; return list; }
  }
  return [];
}

module.exports = {
  name: 'micromenu',
  aliases: ['mmenu', 'pmenu', 'premiummenu'],
  category: 'general',
  description: 'Premium menu from Ladybug Micro: categories, search, fitted to your screen',
  usage: '.micromenu [category | search <word> | all]',

  async execute(sock, msg, args, extra = {}) {
    const reply = extra.reply || ((t) => sock.sendMessage(msg.key.remoteJid, { text: t }, { quoted: msg }));
    if (!menu) return reply('\u26a0\ufe0f Premium menu is not installed. Run the Ladybug Micro installer once.');
    const cmds = commandList();
    if (!cmds.length) return reply('\u26a0\ufe0f I could not read the command list.');
    const cfg = h ? h.load() : {};
    const out = menu.build({
      commands: cmds,
      query: (args || []).join(' '),
      user: msg && msg.pushName,
      isOwner: !!(extra.isOwner || extra.isSudo),
      prefix: extra.prefix || '.',
      command: extra.asMenu ? 'menu' : 'micromenu',
      cfg,
    });
    // __noSplit: the humanize layer must never burst-split a menu (that is what cut lines in half
    // and sent 3-6 messages). The menu normally arrives as ONE message.
    const jid = msg && msg.key && msg.key.remoteJid;
    for (const page of out.pages.slice(0, 6)) {
      if (jid && sock && typeof sock.sendMessage === 'function') await sock.sendMessage(jid, { text: page, __noSplit: true }, { quoted: msg });
      else await reply(page);
    }
  },
};
