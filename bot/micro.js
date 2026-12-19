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

const USAGE = '.micro pause [minutes] | resume | chat <number> fast|natural|off|reset | chat list | doctor | status | mark [theme <name>|on|off|preview]';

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
      const cur = h.settings();
      return extra.reply(`✨ *Premium watermark*\n\nEnabled: *${cur.pmEnabled ? 'yes' : 'no'}*\nTheme: *${cur.pmTheme || 'premium'}*\nFont: *${cur.pmFont || 'bold'}*  ·  Frame: *${cur.pmFrame || 'star'}*  ·  Badge: *${cur.pmBadge || 'card'}*\nTagline: ${cur.pmTagline || '—'}\nSignature: ${cur.pmSignature || '—'}\nClock: *${cur.pmTime ? 'on' : 'off'}*  ·  Date: *${cur.pmDate ? 'on' : 'off'}*  ·  Verified: *${cur.pmVerify ? 'on' : 'off'}*\n\nUse: .micro mark theme premium|luxury|neon|verified|minimal|classic|bank · .micro mark on|off · .micro mark preview`);
    }
    if (a === 'status') {
      const st = plus.doctor(sock).info;
      const conn = microStatus ? microStatus.block() + '\n\n' : '';
      return extra.reply(`${conn}🐞 *Micro Plus*\n\nPaused: *${st.paused ? 'until ' + new Date(st.pausedUntil).toTimeString().slice(0, 5) : 'no'}*\nEnabled: *${st.enabled ? 'yes' : 'no'}*\nMode: *${st.effectiveMode}* (configured ${st.mode})\nQuiet hours now: *${st.quietNow ? 'yes' : 'no'}*\nBusiness open: *${st.open ? 'yes' : 'no'}*\nChat overrides: *${st.chatOverrides.length ? st.chatOverrides.map((x) => x.key + '=' + x.mode).join(', ') : 'none'}*`);
    }
    return extra.reply('🐞 *Micro Plus*\n\n' + USAGE);
  },
};
