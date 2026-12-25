/**
 * .human - Ladybug Micro controls (owner only)
 * Human-like read receipts, typing indicators and reply pacing, plus service presets
 * for personal bots, small businesses and regulated businesses (banks, lenders).
 */
const h = require('./humanize');

const USAGE = '.human on|off|fast|natural|read|typing|dedupe on/off|limit N|quiet HH:MM HH:MM|quiet off|' +
  'chip student|business|bank|advanced|unlimited|preset advanced|personal|business|regulated|hours HH:MM HH:MM [weekdays|daily|mon,tue..]|hours off|' +
  'afterhours <text>|afterhours off|audit [N]|audit on/off|update|stats|' +
  'split on/off|split <min chars>|think on/off|chatlimit N|warmup on/off|vip add|del <number>|vip list|' +
  'mark [text]|mark style text|mark font ...|mark frame none|box|pill|line|brackets|' +
  'mark time on/off|mark hidden on/off|mark sub <text>|mark link <url>|mark top|bottom|mark preview|' +
  'till [stock|sales [date]|turnover [day|week|month]|pnl [period]|shift|receipt <ref>|link <url> <api-key>|unlink';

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


/* ------------------------------------------------------------------ */
/* Ntando Till commands (.till ...)                                    */
/* ------------------------------------------------------------------ */

function tillChatId(extra, msg) {
  return String((extra && (extra.from || extra.chat)) || (msg && msg.key && msg.key.remoteJid) || 'default');
}

function tillReply(extra, msg, text) {
  if (extra && typeof extra.reply === 'function') return extra.reply(text);
  if (msg && msg.reply) return msg.reply(text);
  return text;
}

function tillModule() {
  try { return require('./till'); } catch (_) { return null; }
}

async function executeTill(sock, msg, args, extra) {
  const till = tillModule();
  if (!till) return tillReply(extra, msg, '❌ Ntando Till integration is not available in this build.');
  const chatId = tillChatId(extra, msg);
  const sub = String(args[0] || '').toLowerCase();
  const rest = args.slice(1);
  const reply = (t) => tillReply(extra, msg, t);
  const fail = (e) => reply(`❌ ${e && e.code === 'TILL_UNCONFIGURED' ? e.message : ('Ntando Till: ' + ((e && e.message) || e))}`);

  if (sub === 'link') {
    if (extra && extra.isOwner === false) return reply('👑 Only the bot owner can link Ntando Till.');
    const url = rest[0];
    const apiKey = rest[1];
    if (!url || !apiKey) return reply('❌ Usage: .till link <url> <api-key>\nExample: .till link https://til-pos-4zky.onrender.com til_xxxxx');
    const r = till.link(chatId, url, apiKey);
    if (!r.ok) return reply('❌ ' + r.error);
    return reply(`✅ *Ntando Till linked* for this chat.\n🔗 ${r.url}\n\nThe till API key is stored server-side and never shown in status. Try \`.till\` for today's sales.`);
  }
  if (sub === 'unlink') {
    if (extra && extra.isOwner === false) return reply('👑 Only the bot owner can unlink Ntando Till.');
    const r = till.unlink(chatId);
    if (!r.ok) return reply('ℹ️ ' + r.error);
    return reply('✅ Ntando Till unlinked from this chat.');
  }
  if (sub === 'status') {
    const st = await till.status(chatId);
    return reply(st.configured
      ? `🏪 *Ntando Till* — connected to ${st.url} (${st.ok ? 'online' : 'unreachable'})`
      : '🏪 *Ntando Till* is not configured. Use `.till link <url> <api-key>` or set TIL_URL and TIL_API_KEY.');
  }
  if (!sub || sub === 'help') {
    if (!sub) {
      try {
        const data = await till.getSummary(chatId, new Date().toISOString().slice(0, 10));
        return reply(till.formatSummary(data));
      } catch (e) { return fail(e); }
    }
    return reply(
      '🏪 *Ntando Till*\n\n' +
      '• `.till` — today\'s sales summary\n' +
      '• `.till stock` — low stock / reorder list\n' +
      '• `.till sales [date]` — sales for a date (YYYY-MM-DD)\n' +
      '• `.till turnover [day|week|month]` — turnover\n' +
      '• `.till pnl [day|week|month]` — profit & loss\n' +
      '• `.till shift` — open shifts / cash-up status\n' +
      '• `.till receipt <order-ref>` — public receipt link\n' +
      '• `.till link <url> <api-key>` — owner only\n' +
      '• `.till unlink` — owner only'
    );
  }
  if (sub === 'stock' || sub === 'lowstock') {
    try {
      const items = await till.getLowStock(chatId);
      return reply(till.formatStock(items));
    } catch (e) { return fail(e); }
  }
  if (sub === 'sales') {
    const date = rest[0] && /^\d{4}-\d{2}-\d{2}$/.test(rest[0]) ? rest[0] : new Date().toISOString().slice(0, 10);
    try {
      const data = await till.getSummary(chatId, date);
      return reply(till.formatSummary(data, date));
    } catch (e) { return fail(e); }
  }
  if (sub === 'turnover') {
    const period = ['day', 'week', 'month'].includes(String(rest[0] || '').toLowerCase()) ? String(rest[0]).toLowerCase() : 'day';
    try {
      const data = await till.getTurnover(chatId, period);
      return reply(till.formatTurnover(data, period));
    } catch (e) { return fail(e); }
  }
  if (sub === 'pnl' || sub === 'profit') {
    const period = ['day', 'week', 'month'].includes(String(rest[0] || '').toLowerCase()) ? String(rest[0]).toLowerCase() : 'month';
    try {
      const data = await till.getProfitLoss(chatId, period);
      return reply(till.formatPnl(data, period));
    } catch (e) { return fail(e); }
  }
  if (sub === 'shift' || sub === 'shifts') {
    try {
      const data = await till.getShifts(chatId);
      return reply(till.formatShifts(data));
    } catch (e) { return fail(e); }
  }
  if (sub === 'receipt') {
    const ref = rest.join(' ').trim();
    if (!ref) return reply('❌ Usage: .till receipt <order-ref>');
    try {
      const data = await till.findOrder(chatId, ref);
      const order = data && (data.order || data);
      if (order && !data.share_url && !data.receipt_url && order.invoice_token) {
        data.share_url = till.receiptUrl(chatId, order.invoice_token);
      }
      return reply(till.formatReceipt(data));
    } catch (e) { return fail(e); }
  }
  return reply('❌ Unknown .till option. Use `.till` for the summary or `.till help`.');
}

module.exports = {
  name: 'human',
  aliases: ['humanmode', 'micro'],
  category: 'owner',
  description: 'Human-like typing, read receipts, pacing and business presets (owner only)',
  usage: USAGE,
  ownerOnly: true,

  async execute(sock, msg, args, extra) {
    if (String(args[0] || '').toLowerCase() === 'till') return executeTill(sock, msg, args.slice(1), extra);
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
      h.applyPreset(b === 'bank' ? 'regulated' : b);
      notice = `\n\n✅ Preset *${h.PRESETS[h.settings().preset].label}* applied.`;
    }
    else if (a === 'chip' && ['student', 'business', 'bank', 'advanced', 'unlimited'].includes(b)) {
      const map = { student: 'personal', business: 'business', bank: 'regulated', advanced: 'advanced', unlimited: 'advanced' };
      h.applyPreset(map[b]);
      if (b === 'unlimited') h.save({ limit: 0, chatLimit: 0, warmup: false });
      notice = `\n\n✅ Chip profile *${b}* applied (${h.PRESETS[h.settings().preset].label}).${b === 'unlimited' ? '\nFlood limit, per-chat limit and warm-up are off. Duplicate guard and AI tag stay on.' : ''}`;
    }
    else if (a === 'chip') {
      return extra.reply('Chip profiles:\n• *student* - fast, light\n• *business* - natural pacing, audit trail\n• *bank* - regulated, locks on\n• *advanced* - full feature set\n• *unlimited* - no flood limit, no per-chat limit, no warm-up\n\nUse: .human chip student|business|bank|advanced|unlimited');
    }
    else if (a === 'preset') {
      return extra.reply('Presets:\n• *advanced* - full feature set, natural pacing, audit trail, quiet hours, plain-text watermark\n• *personal* - fast, light limits\n• *business* - natural pacing, audit trail, duplicate guard locked\n• *regulated* - for banks and lenders: AI disclosure tag and audit trail cannot be turned off, flood limit 1-10\n\nUse: .human preset advanced|personal|business|regulated');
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
    else if (a === 'mark' && b === 'font' && ['smallcaps', 'bold', 'mono', 'italic', 'plain', 'fullwidth', 'circled', 'serif', 'double'].includes((args[2] || '').toLowerCase())) apply({ markFont: args[2].toLowerCase() });
    else if (a === 'mark' && b === 'link' && (args[2] || '').toLowerCase() === 'off') apply({ link: '' });
    else if (a === 'mark' && b === 'link' && /^https:\/\/\S+$/i.test(args[2] || '') && !/github/i.test(args[2])) apply({ link: args[2] });
    else if (a === 'mark' && (b === 'top' || b === 'bottom')) apply({ markPos: b });
    else if (a === 'split' && flag(b) !== null) apply({ split: flag(b) });
    else if (a === 'split' && /^\d+$/.test(b)) apply({ split: true, splitMin: Math.min(1000, Number(b)) });
    else if (a === 'think' && flag(b) !== null) apply({ think: flag(b) });
    else if (a === 'warmup' && flag(b) !== null) apply({ warmup: flag(b) });
    else if (a === 'chatlimit' && /^\d+$/.test(b)) apply({ chatLimit: Math.min(60, Number(b)) });
    else if (a === 'vip' && b === 'list') {
      const list = h.settings().vip || [];
      return extra.reply(list.length
        ? '\ud83d\udc51 *VIP fast lane*\n\n' + list.map((v) => '\u2022 +' + v).join('\n') + '\n\nUse: .human vip del <number>'
        : '\ud83d\udc51 No VIP chats yet. Add one with: .human vip add 263771234567');
    }
    else if (a === 'vip' && (b === 'add' || b === 'del' || b === 'remove') && args[2]) {
      const num = String(args[2]).replace(/\D/g, '');
      if (num.length < 6) return extra.reply('\u274c Send a number or a jid, e.g. .human vip add 263771234567');
      const cur = h.settings().vip || [];
      if (b === 'add') apply({ vip: [...cur, num] });
      else apply({ vip: cur.filter((v) => !num.endsWith(v) && !v.endsWith(num)) });
    }
    else if (a === 'mark' && b === 'frame' && ['none', 'box', 'pill', 'line', 'brackets'].includes((args[2] || '').toLowerCase())) {
      apply({ markFrame: args[2].toLowerCase() });
    }
    else if (a === 'mark' && b === 'time' && flag(args[2]) !== null) apply({ markTime: flag(args[2]) });
    else if (a === 'mark' && (b === 'hidden' || b === 'invisible') && flag(args[2]) !== null) apply({ markInvisible: flag(args[2]) });
    else if (a === 'mark' && b === 'sub' && args.length > 2) apply({ markSub: args.slice(2).join(' ') });
    else if (a === 'mark' && b === 'preview') {
      const s0 = h.settings();
      const m = h.renderMark(s0);
      return extra.reply(
        `\ud83d\udc1e *Watermark preview*\n\n` +
        `Style: *${s0.markStyle}*  \u00b7  Font: *${s0.markFont}*  \u00b7  Frame: *${s0.markFrame}*\n` +
        `Time: *${s0.markTime ? 'on' : 'off'}*  \u00b7  Hidden fingerprint: *${s0.markInvisible ? 'on' : 'off'}*\n\n` +
        `On a reply it looks like:\n\n${m.display}\n\nYour message goes here.\n\n` +
        `Change it with: .human mark frame box|pill|line|brackets|none, .human mark font smallcaps|bold|mono|italic|serif|double|circled|fullwidth|plain, .human mark time on|off`
      );
    }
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
      `  frame *${s.markFrame}* \u00b7 clock *${s.markTime ? 'on' : 'off'}* \u00b7 hidden id *${s.markInvisible ? 'on' : 'off'}*\n` +
      `Burst split: *${s.split ? 'on, ' + s.splitMin + ' chars, max ' + s.splitMax : 'off'}*\n` +
      `Thinking pause: *${s.think ? 'on' : 'off'}*\n` +
      `VIP fast lane: *${(s.vip || []).length ? s.vip.length + ' chat(s)' : 'off'}*\n` +
      `Per-chat limit: *${s.chatLimit ? s.chatLimit + ' msgs / min' : 'off'}*\n` +
      `Warm-up ramp: *${s.warmup ? 'on (limit now ' + h.rampLimit(s) + ')' : 'off'}*\n` +
      `Business hours: *${s.hours ? s.hours.from + ' - ' + s.hours.to + ' ' + dayLabel(s.hours.days) + (h.isOpen(s.hours) ? ' (open now)' : ' (closed now)') : 'always open'}*\n` +
      `After-hours note: *${s.afterHours ? 'on' : 'off'}*\n` +
      `Quiet hours: *${s.quiet ? s.quiet.from + ' - ' + s.quiet.to : 'off'}*\n` +
      `Audit trail: *${s.audit ? 'on' : 'off'}*\n\n` +
      `fast = replies never wait more than ~1.2 s\nnatural = longer, length-based typing time` + notice
    );
  },

  till: {
    name: 'till',
    aliases: ['ntandotill'],
    category: 'owner',
    description: 'Ntando Till POS: sales summary, stock, turnover, P&L, shifts, receipts',
    usage: '.till [stock|sales [date]|turnover [day|week|month]|pnl [period]|shift|receipt <ref>|link <url> <api-key>|unlink]',
    execute: executeTill,
  },
};
