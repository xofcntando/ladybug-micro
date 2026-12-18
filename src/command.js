/**
 * .human - Ladybug Micro controls (owner only)
 * Human-like read receipts, typing indicators and reply pacing, plus service presets
 * for personal bots, small businesses and regulated businesses (banks, lenders).
 */
const h = require('./humanize');

const USAGE = '.human on|off|fast|natural|read|typing|dedupe on/off|limit N|quiet HH:MM HH:MM|quiet off|' +
  'preset advanced|personal|business|regulated|hours HH:MM HH:MM [weekdays|daily|mon,tue..]|hours off|' +
  'afterhours <text>|afterhours off|audit [N]|audit on/off|update|mark ...|stats';

const DAY_NAMES = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };
function parseDays(word) {
  const w = String(word || 'weekdays').toLowerCase();
  if (w === 'weekdays') return [1, 2, 3, 4, 5];
  if (w === 'daily' || w === 'everyday') return [1, 2, 3, 4, 5, 6, 7];
  if (w === 'weekends') return [6, 7];
  const out = w.split(',').map((d) => DAY_NAMES[d.slice(0, 3)]).filter(Boolean);
  return out.length ? out : null;
}
const dayLabel = (d) => (d.length === 7 ? 'daily' : d.length === 5 && d.join() === '1,2,3,4,5' ? 'Mon-Fri'
  : d.map((n) => Object.keys(DAY_NAMES).find((k) => DAY_NAMES[k] === n)).join(','));

module.exports = {
  name: 'human',
  aliases: ['humanmode', 'micro'],
  category: 'owner',
  description: 'Human-like typing, read receipts, pacing and business presets (owner only)',
  usage: USAGE,
  ownerOnly: true,

  async execute(sock, msg, args, extra) {
    const a = (args[0] || '').toLowerCase();
    const b = (args[1] || '').toLowerCase();
    const flag = (v) => (v === 'on' ? true : v === 'off' ? false : null);
    const time = (v) => /^\d{1,2}:\d{2}$/.test(v || '');
    let notice = '';
    const apply = (patch) => {
      const r = h.save(patch);
      if (r && r.blocked) notice = '\n\n🔒 ' + r.blocked.join('\n🔒 ');
      return r;
    };

    if (a === 'on' || a === 'off') apply({ enabled: a === 'on' });
    else if (a === 'fast' || a === 'natural') apply({ mode: a, enabled: true });
    else if ((a === 'read' || a === 'typing') && flag(b) !== null) apply({ [a]: flag(b) });
    else if (a === 'dedupe' && flag(b) !== null) apply({ dedupe: flag(b) });
    else if (a === 'limit' && /^\d+$/.test(b)) apply({ limit: Math.min(60, Number(b)) });
    else if (a === 'quiet' && b === 'off') apply({ quiet: null });
    else if (a === 'quiet' && time(b) && time(args[2])) apply({ quiet: { from: b, to: args[2] } });
    else if (a === 'preset' && ['advanced', 'personal', 'business', 'regulated', 'bank'].includes(b)) {
      h.applyPreset(b);
      notice = `\n\n✅ Preset *${h.PRESETS[h.settings().preset].label}* applied.`;
    }
    else if (a === 'preset') {
      return extra.reply('Presets:\n• *advanced* - full feature set, natural pacing, audit trail, quiet hours, badge watermark\n• *personal* - fast, light limits\n• *business* - natural pacing, audit trail, duplicate guard locked\n• *regulated* - for banks and lenders: AI disclosure tag and audit trail cannot be turned off, flood limit 1-10\n\nUse: .human preset advanced|personal|business|regulated');
    }
    else if (a === 'hours' && b === 'off') apply({ hours: null });
    else if (a === 'hours' && time(b) && time(args[2])) {
      const days = parseDays(args[3]);
      if (!days) return extra.reply('❌ Days: weekdays, daily, weekends or a list like mon,tue,fri');
      apply({ hours: { from: b, to: args[2], days } });
    }
    else if (a === 'afterhours' && b === 'off') apply({ afterHours: '' });
    else if (a === 'afterhours' && args.length > 1) apply({ afterHours: args.slice(1).join(' ') });
    else if (a === 'audit' && flag(b) !== null) apply({ audit: flag(b) });
    else if (a === 'audit') {
      const rows = h.recentAudit(/^\d+$/.test(b) ? Number(b) : 10);
      if (!rows.length) return extra.reply('📒 Nothing recorded since the bot started.');
      const line = (r) => `${r.t.slice(5, 16).replace('T', ' ')} ${r.type}${r.c ? ' #' + r.c.slice(0, 6) : ''}${r.keys ? ' [' + r.keys.join(',') + ']' : ''}${r.to ? ' -> ' + r.to : ''}`;
      return extra.reply('📒 *Audit (metadata only, no message text)*\n\n' + rows.map(line).join('\n'));
    }
    else if (a === 'update') {
      const sh = h.shim();
      if (!sh) return extra.reply('ℹ️ This bot runs Micro without the auto-updater. Re-run the installer to enable it.');
      const r = await sh.checkNow();
      const st = sh.status();
      return extra.reply(`🔄 *Micro updates*\n\nRunning: *v${h.VERSION}*\nAuto-update: *${st.enabled ? 'on' : 'off (MICRO_AUTOUPDATE=0)'}*\nSource: ${st.url}\nResult: ${r}${st.pending ? `\n\n⏳ v${st.pending} is downloaded and verified. It starts after the next bot restart.` : ''}`);
    }
    else if (a === 'mark' && (b === 'off' || b === 'on')) apply({ watermark: b === 'off' ? '' : (h.settings().watermark || h.DEFAULTS.watermark) });
    else if (a === 'mark' && b === 'style' && ['badge', 'card', 'text'].includes((args[2] || '').toLowerCase())) apply({ markStyle: args[2].toLowerCase() });
    else if (a === 'mark' && b === 'font' && ['smallcaps', 'bold', 'mono', 'italic', 'plain'].includes((args[2] || '').toLowerCase())) apply({ markFont: args[2].toLowerCase() });
    else if (a === 'mark' && b === 'link' && (args[2] || '').toLowerCase() === 'off') apply({ link: '' });
    else if (a === 'mark' && b === 'link' && /^https:\/\/\S+$/i.test(args[2] || '') && !/github/i.test(args[2])) apply({ link: args[2] });
    else if (a === 'mark' && (b === 'top' || b === 'bottom')) apply({ markPos: b });
    else if (a === 'mark' && args.length > 1) apply({ watermark: args.slice(1).join(' ').slice(0, 60) });
    else if (a === 'stats') {
      const t = h.getStats();
      return extra.reply(`\ud83d\udcca *Ladybug Micro stats*\n\nHandled: *${t.handled}*\nDuplicates dropped: *${t.duplicates}*\nRate-limited: *${t.limited}*\nAvg typing wait: *${t.avgTypingMs} ms*\nWait saved by overlap: *${Math.round(t.savedMs / 1000)} s*\nRead receipts: *${t.reads}*`);
    }
    else if (a) return extra.reply('❌ Use: ' + USAGE);

    const s = h.settings();
    const killed = !h.isEnabled() && s.enabled;
    return extra.reply(
      `🐞 *Ladybug Micro* v${h.VERSION}\n\n` +
      `Preset: *${h.PRESETS[s.preset].label}*\n` +
      `Status: *${h.isEnabled() ? 'ON' : 'OFF'}*${killed ? ' (disabled by LADYBUG_HUMANIZE=0)' : ''}\n` +
      `Speed: *${s.mode}*${h.effectiveMode(s) !== s.mode ? ` (natural right now)` : ''}\n` +
      `Read receipts: *${s.read ? 'on' : 'off'}*\n` +
      `Typing indicator: *${s.typing ? 'on' : 'off'}*\n` +
      `Duplicate guard: *${s.dedupe ? 'on' : 'off'}*\n` +
      `Flood limit: *${s.limit ? s.limit + ' cmds / 10 s' : 'off'}*\n` +
      `Watermark: *${s.watermark ? h.styleText(s.watermark, s.markFont) + ' (' + (s.markStyle !== 'text' ? 'badge, not copyable' : 'text ' + s.markPos) + ')' : 'off'}*\n` +
      `Business hours: *${s.hours ? s.hours.from + ' - ' + s.hours.to + ' ' + dayLabel(s.hours.days) + (h.isOpen(s.hours) ? ' (open now)' : ' (closed now)') : 'always open'}*\n` +
      `After-hours note: *${s.afterHours ? 'on' : 'off'}*\n` +
      `Quiet hours: *${s.quiet ? s.quiet.from + ' - ' + s.quiet.to : 'off'}*\n` +
      `Audit trail: *${s.audit ? 'on' : 'off'}*\n\n` +
      `fast = replies never wait more than ~1.2 s\nnatural = longer, length-based typing time` + notice
    );
  },
};
