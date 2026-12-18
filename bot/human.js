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
  usage: '.human <on|off|fast|natural|read|typing|dedupe on/off|limit N|quiet 23:00 06:00|quiet off|mark <text>|mark on/off|mark top/bottom|stats>',
  ownerOnly: true,

  async execute(sock, msg, args, extra) {
    const a = (args[0] || '').toLowerCase();
    const b = (args[1] || '').toLowerCase();
    const flag = (v) => (v === 'on' ? true : v === 'off' ? false : null);

    if (a === 'on' || a === 'off') h.save({ enabled: a === 'on' });
    else if (a === 'fast' || a === 'natural') h.save({ mode: a, enabled: true });
    else if ((a === 'read' || a === 'typing') && flag(b) !== null) h.save({ [a]: flag(b) });
    else if (a === 'dedupe' && flag(b) !== null) h.save({ dedupe: flag(b) });
    else if (a === 'limit' && /^\d+$/.test(b)) h.save({ limit: Math.min(60, Number(b)) });
    else if (a === 'quiet' && b === 'off') h.save({ quiet: null });
    else if (a === 'quiet' && /^\d{1,2}:\d{2}$/.test(b) && /^\d{1,2}:\d{2}$/.test(args[2] || '')) h.save({ quiet: { from: b, to: args[2] } });
    else if (a === 'mark' && (b === 'off' || b === 'on')) h.save({ watermark: b === 'off' ? '' : (h.settings().watermark || h.DEFAULTS.watermark) });
    else if (a === 'mark' && b === 'style' && ['badge', 'card', 'text'].includes((args[2] || '').toLowerCase())) h.save({ markStyle: args[2].toLowerCase() });
    else if (a === 'mark' && b === 'font' && ['smallcaps', 'bold', 'mono', 'italic', 'plain'].includes((args[2] || '').toLowerCase())) h.save({ markFont: args[2].toLowerCase() });
    else if (a === 'mark' && b === 'link' && (args[2] || '').toLowerCase() === 'off') h.save({ link: '' });
    else if (a === 'mark' && b === 'link' && /^https:\/\/\S+$/i.test(args[2] || '') && !/github/i.test(args[2])) h.save({ link: args[2] });
    else if (a === 'mark' && (b === 'top' || b === 'bottom')) h.save({ markPos: b });
    else if (a === 'mark' && args.length > 1) h.save({ watermark: args.slice(1).join(' ').slice(0, 60) });
    else if (a === 'stats') {
      const t = h.getStats();
      return extra.reply(`\ud83d\udcca *Ladybug Micro stats*\n\nHandled: *${t.handled}*\nDuplicates dropped: *${t.duplicates}*\nRate-limited: *${t.limited}*\nAvg typing wait: *${t.avgTypingMs} ms*\nWait saved by overlap: *${Math.round(t.savedMs / 1000)} s*\nRead receipts: *${t.reads}*`);
    }
    else if (a) return extra.reply('❌ Use: .human on|off|fast|natural|read|typing|dedupe on/off|limit N|quiet HH:MM HH:MM|quiet off|stats');

    const s = h.settings();
    const killed = !h.isEnabled() && s.enabled;
    return extra.reply(
      `🐞 *Ladybug Micro*\n\n` +
      `Status: *${h.isEnabled() ? 'ON' : 'OFF'}*${killed ? ' (disabled by LADYBUG_HUMANIZE=0)' : ''}\n` +
      `Speed: *${s.mode}*\n` +
      `Read receipts: *${s.read ? 'on' : 'off'}*\n` +
      `Typing indicator: *${s.typing ? 'on' : 'off'}*\n` +
      `Duplicate guard: *${s.dedupe ? 'on' : 'off'}*\n` +
      `Flood limit: *${s.limit ? s.limit + ' cmds / 10 s' : 'off'}*\n` +
      `Watermark: *${s.watermark ? h.styleText(s.watermark, s.markFont) + ' (' + (s.markStyle !== 'text' ? 'badge, not copyable' : 'text ' + s.markPos) + ')' : 'off'}*\n` +
      `Quiet hours: *${s.quiet ? s.quiet.from + ' - ' + s.quiet.to : 'off'}*\n\n` +
      `fast = replies never wait more than ~1.2 s\nnatural = longer, length-based typing time`
    );
  },
};
