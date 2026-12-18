/**
 * .human - Ladybug Micro controls (owner only)
 * Human-like read receipts, typing indicators and reply pacing.
 */
const h = require('../../utils/humanize');

module.exports = {
  name: 'human',
  aliases: ['humanmode', 'micro'],
  category: 'owner',
  description: 'Human-like typing, read receipts and pacing (owner only)',
  usage: '.human <on|off|fast|natural|read on|read off|typing on|typing off>',
  ownerOnly: true,

  async execute(sock, msg, args, extra) {
    const a = (args[0] || '').toLowerCase();
    const b = (args[1] || '').toLowerCase();
    const flag = (v) => (v === 'on' ? true : v === 'off' ? false : null);

    if (a === 'on' || a === 'off') h.save({ enabled: a === 'on' });
    else if (a === 'fast' || a === 'natural') h.save({ mode: a, enabled: true });
    else if ((a === 'read' || a === 'typing') && flag(b) !== null) h.save({ [a]: flag(b) });
    else if (a) return extra.reply('❌ Use: .human on|off|fast|natural|read on/off|typing on/off');

    const s = h.settings();
    const killed = !h.isEnabled() && s.enabled;
    return extra.reply(
      `🐞 *Ladybug Micro*\n\n` +
      `Status: *${h.isEnabled() ? 'ON' : 'OFF'}*${killed ? ' (disabled by LADYBUG_HUMANIZE=0)' : ''}\n` +
      `Speed: *${s.mode}*\n` +
      `Read receipts: *${s.read ? 'on' : 'off'}*\n` +
      `Typing indicator: *${s.typing ? 'on' : 'off'}*\n\n` +
      `fast = replies never wait more than ~1.2 s\nnatural = longer, length-based typing time`
    );
  },
};
