/**
 * Micro connection status — one place the bot asks "is Micro connected?".
 * Works with the loader (utils/humanize.js) and the signed core.
 */
function status() {
  let h;
  try { h = require('./humanize'); } catch (_) { return { connected: false, version: null }; }
  const sh = typeof h.shim === 'function' ? h.shim() : null;
  const st = sh && typeof sh.status === 'function' ? sh.status() : null;
  let cfg = null;
  try { cfg = h.settings(); } catch (_) {}
  return {
    connected: !!(sh && (st ? st.connected !== false : true)),
    version: h.VERSION || (st && st.running) || null,
    url: st && st.url ? st.url : null,
    autoUpdate: st ? !!st.enabled : null,
    pending: st ? st.pending || null : null,
    enabled: typeof h.isEnabled === 'function' ? h.isEnabled() : null,
    preset: cfg ? cfg.preset : null,
    mode: cfg ? cfg.mode : null,
  };
}

/** One-line badge for menus and status cards. */
function badge() {
  const s = status();
  return s.connected ? `🟢 *Micro connected* \`v${s.version || '?'}\`` : '⚪ Micro offline';
}

/** Multi-line block for .human / .micro status. */
function block() {
  const s = status();
  if (!s.connected) return '⚪ *Micro:* not connected (loader not attached — run the installer once).';
  const lines = [`🟢 *Micro connected* — v${s.version}${s.enabled ? '' : ' (pacing OFF)'}`];
  if (s.preset) lines.push(`Preset: *${s.preset}* · Mode: *${s.mode}*`);
  if (s.url) lines.push(`Updates: *${s.autoUpdate ? 'on' : 'off'}* · ${s.url}`);
  if (s.pending) lines.push(`⏳ v${s.pending} downloaded — starts after next restart`);
  return lines.join('\n');
}

module.exports = { status, badge, block };
