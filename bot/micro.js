/**
 * .micro - Ladybug Micro Plus (owner only): pause, per-chat modes, health check.
 *   .micro pause [minutes]           snooze pacing (default 60, max 1440)
 *   .micro resume                    resume immediately
 *   .micro chat <number> fast|natural|off|reset
 *   .micro chat list
 *   .micro doctor                    health check with warnings
 *   .micro status                    pause + overrides summary
 */
const h = require('../../utils/humanize');
let plus;
try { plus = require('../../utils/plus'); } catch (_) { plus = null; }
let microStatus;
try { microStatus = require('../../utils/microstatus'); } catch (_) { microStatus = null; }

const USAGE = '.micro pause [minutes] | resume | chat <number> fast|natural|off|reset | chat list | doctor | status | menu [on|off|status|names <a,b>] | report [on|off|now|today|time HH:MM|tz <Zone>] | mark [theme <name>|on|off|preview|lint|fit|rule|thumb|every|minchars|chats|taglines]';

module.exports = {
  name: 'micro',
  aliases: ['plus'],
  category: 'owner',
  description: 'Micro Plus: pause pacing, per-chat modes, health check (owner only)',
  usage: USAGE,
  ownerOnly: true,

  async execute(sock, msg, args, extra) {
    if (!plus) return extra.reply('⚠️ Micro Plus is not installed. Run the Ladybug Micro installer once.');
    const a = String(args[0] || '').toLowerCase();
    const b = String(args[1] || '').toLowerCase();

    if (a === 'pause') {
      const minutes = args[1] && /^\d+$/.test(args[1]) ? Number(args[1]) : 60;
      const r = plus.pause(minutes);
      const at = new Date(r.pausedUntil);
      return extra.reply(`⏸️ *Pacing paused* for ${r.minutes} minute${r.minutes === 1 ? '' : 's'} (until ${at.toTimeString().slice(0, 5)}).\nReplies go out immediately. Resume early with: .micro resume`);
    }
    if (a === 'resume' || a === 'unpause') {
      plus.resume();
      return extra.reply('▶️ *Pacing resumed.*');
    }
    if (a === 'chat') {
      if (b === 'list' || b === '') {
        const list = plus.chatList();
        if (!list.length) return extra.reply('💬 No per-chat modes yet.\n\nUse: .micro chat 263771234567 off');
        return extra.reply('💬 *Per-chat modes*\n\n' + list.map((x) => `• ${x.key} → *${x.mode}*`).join('\n') + '\n\nChange: .micro chat <number> fast|natural|off|reset');
      }
      const r = plus.chatSet(args[1], args[2]);
      if (!r.ok) return extra.reply('❌ ' + r.error);
      return extra.reply(r.mode === 'reset'
        ? `♻️ Chat ${r.key} is back to the default pacing.`
        : `✅ Chat ${r.key} → *${r.mode}*${r.mode === 'off' ? ' (no pacing, no read receipts)' : ''}`);
    }
    if (a === 'doctor') {
      const d = plus.doctor(sock);
      const lines = d.warnings.length ? d.warnings.map((w) => '⚠️ ' + w).join('\n') : '✅ No warnings.';
      const conn = microStatus ? microStatus.block() + '\n\n' : '';
      return extra.reply(`${conn}🩺 *Micro doctor*\n\n${lines}\n\nPaused: *${d.info.paused ? 'yes' : 'no'}*\nMode: *${d.info.effectiveMode}* (configured ${d.info.mode})\nPreset: *${d.info.preset}*\nChat overrides: *${d.info.chatOverrides.length}*`);
    }
    if (a === 'menu') {
      let mm;
      try { mm = require('../../utils/micromenu'); } catch (_) { mm = null; }
      if (!mm) return extra.reply('⚠️ Premium menu is not installed. Run the Ladybug Micro installer once.');
      const h2 = require('../../utils/humanize');
      if (b === 'on' || b === 'off') {
        h2.save({ menuReplace: b === 'on' });
        return extra.reply(b === 'on'
          ? `✨ *Premium menu is now your menu.*\n\n${mm.namesOf(h2.load()).map((n) => '.' + n).join(', ')} now opens the Micro menu. If it ever fails, your old menu answers instead.\nTurn off: .micro menu off`
          : '✨ *Premium menu off.* Your original menu answers again. (.micromenu still works.)');
      }
      if (b === 'names') {
        const list = String(args.slice(2).join(' ')).split(/[\s,]+/).map((x) => x.replace(/^[.!/#]/, '').toLowerCase()).filter((x) => /^[a-z0-9_-]{1,20}$/.test(x)).slice(0, 8);
        if (!list.length) return extra.reply('Use: .micro menu names menu,help  (which commands the premium menu answers to)');
        h2.save({ menuNames: list });
        return extra.reply(`✨ The premium menu answers to: ${list.map((n) => '.' + n).join(', ')}`);
      }
      const cfg2 = h2.load();
      return extra.reply(`✨ *Premium menu*\n\nReplaces your menu: *${mm.isActive(cfg2) ? 'yes' : 'no'}*\nAnswers to: ${mm.namesOf(cfg2).map((n) => '.' + n).join(', ')}\n\nUse: .micro menu on | off | names menu,help\nAlways available: .micromenu`);
    }
    if (a === 'mark') {
      let pm;
      try { pm = require('../../utils/premiummark'); } catch (_) { pm = null; }
      if (!pm) return extra.reply('⚠️ Premium watermark is not installed. Run the Ladybug Micro installer once.');
      const sub = String(args[1] || '').toLowerCase();
      const h = require('../../utils/humanize');
      if (sub === 'theme' || sub === 'preset') {
        const name = String(args[2] || '').toLowerCase();
        if (!pm.THEMES[name]) return extra.reply('🎨 Themes: ' + Object.keys(pm.THEMES).join(', ') + '\n\nUse: .micro mark theme premium');
        h.save(pm.theme(name));
        const r = pm.render(h.load());
        return extra.reply(`✨ *Premium watermark theme:* ${name}\n\n${r.display}\n${r.tagline ? '\n_' + r.tagline + '_' : ''}${r.signature ? '\n' + r.signature : ''}`);
      }
      if (sub === 'on' || sub === 'off') {
        h.save({ pmEnabled: sub === 'on' });
        return extra.reply(sub === 'on' ? '✨ Premium watermark *on*.' : '✨ Premium watermark *off* (classic watermark applies).');
      }
      if (sub === 'preview') {
        const r = pm.render(h.load());
        return extra.reply(`✨ *Premium watermark preview*\n\n${r.display}${r.tagline ? '\n\n_' + r.tagline + '_' : ''}${r.signature ? '\n' + r.signature : ''}\n\nThemes: ${Object.keys(pm.THEMES).join(', ')}`);
      }
      if (sub === 'lint' || (sub === 'fit' && !args[2])) {
        const l = pm.lint(h.load());
        const warn = l.warnings.length ? l.warnings.map((w) => '⚠️ ' + w).join('\n') : '✅ Everything fits.';
        return extra.reply(`📏 *Watermark fit check*\n\nFit: *${l.fit ? 'on' : 'off'}*  ·  limit: *${l.maxWidth}* cols\nTitle: ${l.title}\n  → *${l.titleWidth}* cols ${l.titleOk ? '✅' : '❌'}\nCard line: ${l.cardBody || '(none)'}\n  → *${l.cardBodyWidth}* cols (max 30)\nRuler limit: *${l.rule}*  ·  thumb: *${l.thumb}*\nTag once per: *${l.every ? l.every + ' min' : 'every reply'}*  ·  chats: *${l.chats}*\n\n${warn}`);
      }
      if (sub === 'fit') {
        const v = String(args[2] || '').toLowerCase();
        if (v === 'on' || v === 'off') { h.save({ pmFit: v === 'on' }); return extra.reply(v === 'on' ? '📏 Fit *on*: tags and menus are kept inside the screen.' : '📏 Fit *off*: nothing is shortened (long lines may wrap).'); }
        if (/^\d+$/.test(v)) { const n = Math.min(60, Math.max(16, Number(v))); h.save({ pmFit: true, pmMaxWidth: n }); return extra.reply(`📏 Watermark width limit: *${n}* columns.`); }
        return extra.reply('Use: .micro mark fit on|off|<16-60>');
      }
      if (sub === 'report') {
        let rp; try { rp = require('../../utils/report'); } catch (_) { rp = null; }
        if (!rp) return extra.reply('The daily report is not installed on this bot yet.');
        const v = String(args[2] || 'status').toLowerCase();
        if (v === 'on' || v === 'off') { h.save({ rpEnabled: v === 'on' }); const s = rp.status(h.load()); return extra.reply(v === 'on' ? `📊 Daily report *on*: every day at *${s.time}* (${s.tz}), sent to your own chat.` : '📊 Daily report *off*.'); }
        if (v === 'now') return extra.reply(rp.build(h.load()));
        if (v === 'today') return extra.reply(rp.build(h.load(), rp.parts(new Date(), rp.status(h.load()).tz).day));
        if (v === 'time') {
          const m = /^(\d{1,2})[:.h]?(\d{2})?$/.exec(String(args[3] || ''));
          if (!m || Number(m[1]) > 23 || Number(m[2] || 0) > 59) return extra.reply('Use: .micro report time 08:00');
          h.save({ rpHour: Number(m[1]), rpMinute: Number(m[2] || 0) });
          const s = rp.status(h.load());
          return extra.reply(`📊 Daily report time: *${s.time}* (${s.tz}).`);
        }
        if (v === 'tz') {
          const z = String(args[3] || '');
          try { new Intl.DateTimeFormat('en-GB', { timeZone: z }); } catch (_) { return extra.reply('Use: .micro report tz Africa/Harare'); }
          h.save({ rpTz: z });
          return extra.reply(`📊 Daily report time zone: *${z}*.`);
        }
        const s = rp.status(h.load());
        return extra.reply(`📊 *Daily report:* ${s.enabled ? 'on' : 'off'}\nTime: *${s.time}* (${s.tz})\n\n.micro report on|off\n.micro report now (yesterday)\n.micro report today (so far)\n.micro report time 08:00\n.micro report tz Africa/Harare`);
      }
      if (sub === 'tick') {
        const v = String(args[2] || '').toLowerCase();
        if (v === 'on' || v === 'off') { h.save(v === 'on' ? pm.theme('ladybug') : { pmTick: false }); return extra.reply(v === 'on' ? '✦ Micro mark *on*: only a tiny ✦ ʟᴀᴅʏʙᴜɢ mark beside the time, nothing on top.' : '✦ Micro mark *off*.'); }
        if (v === 'time') {
          const o = String(args[3] || '').toLowerCase();
          if (o !== 'on' && o !== 'off') return extra.reply('Use: .micro mark tick time on|off');
          h.save({ pmTickTime: o === 'on' });
          return extra.reply(o === 'on' ? '✦ Micro mark now shows the time first: ✦ ʟᴀᴅʏʙᴜɢ' : '✦ Micro mark shows no time.');
        }
        if (v === 'text') {
          const t = args.slice(3).join(' ').trim();
          if (!t) return extra.reply('Use: .micro mark tick text <up to 16 characters>');
          h.save({ pmTick: true, pmTickText: t.slice(0, 16) });
          return extra.reply(`✦ Micro mark text: *${t.slice(0, 16)}*`);
        }
        return extra.reply('Use: .micro mark tick on|off  or  .micro mark tick text ✦ ʟᴀᴅʏʙᴜɢ');
      }
      if (sub === 'rule') {
        const n = Number(args[2]);
        if (!Number.isFinite(n) || n < 4 || n > 40) return extra.reply('Use: .micro mark rule <4-40>  (longest ═══ line allowed in any reply, default 18)');
        h.save({ pmRule: Math.floor(n) });
        return extra.reply(`📏 Longest ruler/box line is now *${Math.floor(n)}* characters.`);
      }
      if (sub === 'thumb') {
        const v = String(args[2] || '').toLowerCase();
        if (!['ntandomods', 'ladybug', 'none'].includes(v)) return extra.reply('Use: .micro mark thumb ntandomods|ladybug|none');
        h.save({ pmThumb: v });
        return extra.reply(`🖼️ Card thumbnail: *${v}*.`);
      }
      if (sub === 'every') {
        const n = Number(args[2]);
        if (!Number.isFinite(n) || n < 0 || n > 1440) return extra.reply('Use: .micro mark every <minutes>  (0 = tag every reply, 30 = at most once per chat every 30 min)');
        h.save({ pmEvery: Math.floor(n) });
        return extra.reply(n ? `⏱️ Each chat is tagged at most once per *${Math.floor(n)}* min.` : '⏱️ Every reply is tagged.');
      }
      if (sub === 'minchars') {
        const n = Number(args[2]);
        if (!Number.isFinite(n) || n < 0 || n > 500) return extra.reply('Use: .micro mark minchars <0-500>  (replies shorter than this are never tagged)');
        h.save({ pmMinChars: Math.floor(n) });
        return extra.reply(n ? `✂️ Replies under *${Math.floor(n)}* characters are not tagged.` : '✂️ Short replies are tagged too.');
      }
      if (sub === 'chats') {
        const v = String(args[2] || '').toLowerCase();
        if (!['all', 'private', 'groups'].includes(v)) return extra.reply('Use: .micro mark chats all|private|groups');
        h.save({ pmChats: v });
        return extra.reply(`💬 Watermark applies to: *${v}* chats.`);
      }
      if (sub === 'taglines') {
        const act = String(args[2] || '').toLowerCase();
        const cur0 = pm.cfgOf(h.load()).pmTaglines;
        if (act === 'add') {
          const t = args.slice(3).join(' ').trim();
          if (!t) return extra.reply('Use: .micro mark taglines add <text>');
          const next = [...cur0, t.slice(0, 40)].slice(0, 8);
          h.save({ pmTaglines: next });
          return extra.reply(`🔁 Tagline added (${next.length}/8). They rotate so replies are not identical.`);
        }
        if (act === 'clear') { h.save({ pmTaglines: [] }); return extra.reply('🔁 Tagline rotation cleared.'); }
        return extra.reply('🔁 *Tagline rotation*\n\n' + (cur0.length ? cur0.map((t, i) => `${i + 1}. ${t}`).join('\n') : 'None (one fixed tagline).') + '\n\nUse: .micro mark taglines add <text> | clear');
      }
      const cur = h.settings();
      return extra.reply(`✨ *Premium watermark*\n\nEnabled: *${cur.pmEnabled ? 'yes' : 'no'}*\nTheme: *${cur.pmTheme || 'premium'}*\nFont: *${cur.pmFont || 'bold'}*  ·  Frame: *${cur.pmFrame || 'star'}*  ·  Badge: *${cur.pmBadge || 'card'}*\nTagline: ${cur.pmTagline || '—'}\nSignature: ${cur.pmSignature || '—'}\nClock: *${cur.pmTime ? 'on' : 'off'}*  ·  Date: *${cur.pmDate ? 'on' : 'off'}*  ·  Verified: *${cur.pmVerify ? 'on' : 'off'}*\n\nUse: .micro mark theme premium|luxury|neon|verified|minimal|classic|bank|ntandomods|compact · .micro mark on|off · .micro mark preview\nFit: .micro mark lint | fit on|off|<width> | rule <n> | thumb ntandomods|ladybug|none\nSmart: .micro mark every <min> | minchars <n> | chats all|private|groups | taglines add|clear`);
    }
    if (a === 'status') {
      const st = plus.doctor(sock).info;
      const conn = microStatus ? microStatus.block() + '\n\n' : '';
      return extra.reply(`${conn}🐞 *Micro Plus*\n\nPaused: *${st.paused ? 'until ' + new Date(st.pausedUntil).toTimeString().slice(0, 5) : 'no'}*\nEnabled: *${st.enabled ? 'yes' : 'no'}*\nMode: *${st.effectiveMode}* (configured ${st.mode})\nQuiet hours now: *${st.quietNow ? 'yes' : 'no'}*\nBusiness open: *${st.open ? 'yes' : 'no'}*\nChat overrides: *${st.chatOverrides.length ? st.chatOverrides.map((x) => x.key + '=' + x.mode).join(', ') : 'none'}*`);
    }
    return extra.reply('🐞 *Micro Plus*\n\n' + USAGE);
  },
};
