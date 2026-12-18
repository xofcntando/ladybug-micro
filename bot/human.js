/**
 * .human - Ladybug Micro controls (owner only).
 * This file is a thin, stable doorway. The real command lives inside the Micro core
 * (utils/humanize.js), so a core upgrade also upgrades this command without touching the bot.
 */
const h = require('../../utils/humanize');
const cmd = h.command || {};

module.exports = {
  name: 'human',
  aliases: ['humanmode', 'micro'],
  category: 'owner',
  description: 'Human-like typing, read receipts, pacing and business presets (owner only)',
  usage: cmd.usage || '.human',
  ownerOnly: true,
  execute: (sock, msg, args, extra) => (cmd.execute ? cmd.execute(sock, msg, args, extra) : extra.reply('Ladybug Micro is loading, try again.')),
};
