/**
 * .human - Ladybug Micro controls (owner only).
 * This file is a thin, stable doorway. The real command lives inside the Micro core
 * (utils/humanize.js), so a core upgrade also upgrades this command without touching the bot.
 */
const h = require('../../utils/humanize');
const cmd = h.command || {};
let microStatus;
try { microStatus = require('../../utils/microstatus'); } catch (_) { microStatus = null; }

module.exports = {
  name: 'human',
  aliases: ['humanmode'],
  category: 'owner',
  description: 'Human-like typing, read receipts, pacing and business presets (owner only)',
  usage: cmd.usage || '.human',
  ownerOnly: true,
  execute: (sock, msg, args, extra) => {
    if (!cmd.execute) return extra.reply('Ladybug Micro is loading, try again.');
    // The bare status view also carries the connection badge so the owner can see Micro is live.
    if (!args || !args.length) {
      const reply = extra.reply;
      const wrapped = Object.assign({}, extra, {
        reply: async (text) => {
          const badge = microStatus ? `\n\n${microStatus.block()}` : '';
          return reply(String(text) + badge);
        },
      });
      return cmd.execute(sock, msg, args, wrapped);
    }
    return cmd.execute(sock, msg, args, extra);
  },
};
