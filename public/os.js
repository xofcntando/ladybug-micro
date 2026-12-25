(function(){
'use strict';
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtMs = (n) => n == null ? '—' : (n < 1000 ? Math.round(n) + ' ms' : (n/1000).toFixed(n < 10000 ? 2 : 1) + ' s');
const fmtUptime = (ms) => { if (!ms && ms !== 0) return '—'; const s = Math.floor(ms/1000); const d = Math.floor(s/86400), h = Math.floor(s%86400/3600), m = Math.floor(s%3600/60); return (d?d+'d ':'') + (h?h+'h ':'') + m + 'm'; };
const timeAgo = (t) => { if (!t) return '—'; const s = Math.max(0, Math.floor((Date.now()-t)/1000)); if (s<60) return s+'s ago'; if (s<3600) return Math.floor(s/60)+'m ago'; return Math.floor(s/3600)+'h ago'; };
let TOKEN = '';
try { TOKEN = localStorage.getItem('micro_os_token') || ''; } catch(_) {}
let STATUS = null, SETTINGS = null, PRESETS = null;
async function api(path, opts) {
opts = opts || {};
const headers = Object.assign({'content-type':'application/json'}, opts.headers || {});
if (TOKEN) headers.authorization = 'Bearer ' + TOKEN;
const res = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
let data = null;
try { data = await res.json(); } catch(_) {}
if (!res.ok) { const e = new Error((data && data.error) || ('HTTP ' + res.status)); e.status = res.status; e.data = data; throw e; }
return data;
}
function toastIn(win, text, kind) {
const box = $('.msg', win); if (!box) return;
box.className = 'msg ' + (kind || 'ok'); box.textContent = text; box.style.display = 'block';
clearTimeout(box._t); box._t = setTimeout(() => { box.style.display = 'none'; }, 5000);
}
function settingsTokenNote() {
const n = $('#tokenNote');
if (!n) return;
n.textContent = TOKEN
? 'Token saved in this browser. Protected actions will use it when the server requires one.'
: 'No token set. Saving settings needs the token only when MICRO_TOKEN is configured on the server; otherwise everything works without one.';
}
function saveToken(v) {
TOKEN = v.trim();
try { TOKEN ? localStorage.setItem('micro_os_token', TOKEN) : localStorage.removeItem('micro_os_token'); } catch(_) {}
settingsTokenNote(); refreshStatus();
}
/* ---------- window manager ---------- */
let zTop = 20, wid = 0;
const openWins = new Map(); // appId -> {el, taskEl, app}
const APPS = [
{ id:'search', title:'Search', icon:'🔎', w:720, h:600, render:renderSearch },
{ id:'status', title:'My Bot', icon:'🐞', w:560, h:470, render:renderStatus, refresh:refreshStatusWin },
{ id:'settings', title:'Control Panel', icon:'⚙️', w:660, h:580, render:renderSettings },
{ id:'stats', title:'Stats Monitor', icon:'📊', w:560, h:460, render:renderStats, refresh:refreshStatsWin },
{ id:'lab', title:'Pacing Lab', icon:'🧪', w:640, h:560, render:renderLab },
{ id:'mark', title:'Watermark Studio', icon:'🏷️', w:600, h:540, render:renderMarkWin },
{ id:'demo', title:'WhatsApp Demo', icon:'💬', w:470, h:600, render:renderDemo },
{ id:'auto', title:'Automations', icon:'⏰', w:680, h:600, render:renderAutomations },
{ id:'mcp', title:'MCP', icon:'🧩', w:680, h:600, render:renderMcp },
{ id:'health', title:'Health', icon:'🩺', w:600, h:520, render:renderDoctor, refresh:refreshDoctorWin },
{ id:'audit', title:'Audit Log', icon:'📜', w:560, h:440, render:renderAudit },
{ id:'commands', title:'Commands', icon:'⌨️', w:600, h:500, render:renderCommands },
{ id:'till', title:'Ntando Till', icon:'🏪', w:600, h:520, render:renderTill, refresh:refreshTillWin },
];
function buildIcons() {
const box = $('#icons'), sm = $('#smgrid');
APPS.forEach(app => {
const b = document.createElement('button'); b.className = 'icon';
b.innerHTML = '<span class="glyph">' + app.icon + '</span><span>' + esc(app.title) + '</span>';
b.addEventListener('click', () => openApp(app.id));
box.appendChild(b);
const s = document.createElement('button');
s.innerHTML = '<b>' + app.icon + '</b>' + esc(app.title);
s.addEventListener('click', () => { openApp(app.id); closeStart(); });
sm.appendChild(s);
});
}
function openApp(id) {
const app = APPS.find(a => a.id === id); if (!app) return;
if (openWins.has(id)) { focusWin(openWins.get(id)); return; }
const el = document.createElement('div');
el.className = 'win';
const w = Math.min(app.w, window.innerWidth - 30), h = Math.min(app.h, window.innerHeight - 90);
const off = (openWins.size % 6) * 26;
el.style.width = w + 'px'; el.style.height = h + 'px';
el.style.left = Math.max(12, Math.round((window.innerWidth - w)/2) + off - 60) + 'px';
el.style.top = Math.max(12, Math.round((window.innerHeight - h - 60)/2) + off - 40) + 'px';
el.innerHTML =
'<div class="tb"><div class="t"><i>' + app.icon + '</i>' + esc(app.title) + '</div>' +
'<div class="btns"><button class="mn" title="Minimize">—</button><button class="mx" title="Maximize">▢</button><button class="x" title="Close">✕</button></div></div>' +
'<div class="body"><div class="msg" style="display:none"></div><div class="content"></div></div>' +
'<div class="rz" title="Resize"></div>';
$('#desktop').appendChild(el);
const rec = { el, app, id };
openWins.set(id, rec);
const taskEl = document.createElement('button'); taskEl.className = 'task'; taskEl.innerHTML = app.icon + ' ' + esc(app.title);
taskEl.addEventListener('click', () => {
if (el.classList.contains('min')) { el.classList.remove('min'); focusWin(rec); }
else if (el.style.zIndex == zTop) { el.classList.add('min'); taskEl.classList.remove('active'); }
else focusWin(rec);
});
$('#tasks').appendChild(taskEl); rec.taskEl = taskEl;
$('.x', el).addEventListener('click', () => closeWin(rec));
$('.mn', el).addEventListener('click', () => { el.classList.add('min'); taskEl.classList.remove('active'); });
$('.mx', el).addEventListener('click', () => { el.classList.toggle('max'); focusWin(rec); });
$('.tb', el).addEventListener('dblclick', (e) => { if (!e.target.closest('button')) el.classList.toggle('max'); });
makeDraggable(el, $('.tb', el));
makeResizable(el, $('.rz', el));
el.addEventListener('pointerdown', () => focusWin(rec));
rec.app.render(el, rec);
focusWin(rec);
if (rec.app.refresh) rec.app.refresh(el, rec);
}
function focusWin(rec) {
openWins.forEach(r => { r.el.style.zIndex = 10; r.taskEl.classList.remove('active'); });
rec.el.style.zIndex = ++zTop; rec.taskEl.classList.add('active');
rec.el.classList.remove('min');
}
function closeWin(rec) {
rec.el.remove(); rec.taskEl.remove(); openWins.delete(rec.id);
}
function makeDraggable(el, handle) {
let sx, sy, ox, oy, dragging = false;
handle.addEventListener('pointerdown', (e) => {
if (e.target.closest('button')) return;
if (el.classList.contains('max')) return;
dragging = true; sx = e.clientX; sy = e.clientY;
const r = el.getBoundingClientRect(); ox = r.left; oy = r.top;
handle.setPointerCapture(e.pointerId);
});
handle.addEventListener('pointermove', (e) => {
if (!dragging) return;
const nx = Math.max(-el.offsetWidth + 80, Math.min(window.innerWidth - 60, ox + e.clientX - sx));
const ny = Math.max(0, Math.min(window.innerHeight - 60, oy + e.clientY - sy));
el.style.left = nx + 'px'; el.style.top = ny + 'px';
});
handle.addEventListener('pointerup', () => { dragging = false; });
handle.addEventListener('pointercancel', () => { dragging = false; });
}
function makeResizable(el, grip) {
let sx, sy, ow, oh, on = false;
grip.addEventListener('pointerdown', (e) => {
if (el.classList.contains('max')) return;
on = true; sx = e.clientX; sy = e.clientY; ow = el.offsetWidth; oh = el.offsetHeight;
grip.setPointerCapture(e.pointerId); e.stopPropagation();
});
grip.addEventListener('pointermove', (e) => {
if (!on) return;
el.style.width = Math.max(300, ow + e.clientX - sx) + 'px';
el.style.height = Math.max(180, oh + e.clientY - sy) + 'px';
});
grip.addEventListener('pointerup', () => { on = false; });
grip.addEventListener('pointercancel', () => { on = false; });
}
/* ---------- status polling ---------- */
async function refreshStatus() {
try {
const s = await api('/api/status');
STATUS = s; SETTINGS = s; PRESETS = s.presets;
$('#connDot').className = 'dot ok';
$('#connText').textContent = s.enabled ? 'Micro connected' : 'disabled';
$('#modePill').textContent = 'mode ' + (s.effectiveMode || s.mode);
openWins.forEach(r => { if (r.app.refresh) r.app.refresh(r.el, r); });
} catch (e) {
$('#connDot').className = 'dot bad';
$('#connText').textContent = e.status === 401 ? 'auth needed' : 'offline';
}
}
function tickClock() {
const d = new Date();
const hh = String(d.getHours()).padStart(2,'0'), mm = String(d.getMinutes()).padStart(2,'0');
const date = d.toLocaleDateString(undefined, { weekday:'short', day:'numeric', month:'short' });
$('#clock').innerHTML = hh + ':' + mm + '<small>' + esc(date) + '</small>';
}
setInterval(tickClock, 1000); tickClock();
setInterval(refreshStatus, 5000);
/* ---------- apps ---------- */
function renderStatus(el) {
$('.content', el).innerHTML =
'<div class="grid g3" id="stTiles"></div>' +
'<h2 class="sec">Outgoing watermark</h2>' +
'<div class="waprev" id="stMark"></div>' +
'<h2 class="sec">Quick actions</h2>' +
'<div class="row">' +
'<button class="btn primary" id="stFast">⚡ Fast mode</button>' +
'<button class="btn" id="stNatural">🌙 Natural mode</button>' +
'<button class="btn" id="stToggle">Toggle pacing</button>' +
'<button class="btn" id="stPause">⏸ Pause 1h</button>' +
'<button class="btn" id="stResume">▶ Resume</button>' +
'<button class="btn" id="stRefresh">Refresh</button>' +
'</div>' +
'<p class="hint" style="margin-top:10px">Ladybug Micro v<span id="stVer"></span> · server up <span id="stUp"></span> · <span id="stPreset"></span></p>';
$('#stFast', el).addEventListener('click', () => quickSave(el, { mode: 'fast' }));
$('#stNatural', el).addEventListener('click', () => quickSave(el, { mode: 'natural' }));
$('#stToggle', el).addEventListener('click', () => quickSave(el, { enabled: !(STATUS && STATUS.enabled) }));
$('#stPause', el).addEventListener('click', () => pauseFor(el, 60));
$('#stResume', el).addEventListener('click', () => pauseFor(el, 0));
$('#stRefresh', el).addEventListener('click', refreshStatus);
refreshStatusWin(el);
}
async function pauseFor(el, minutes) {
try {
await api('/api/pause', { method:'POST', body:{ minutes } });
toastIn(el, minutes > 0 ? 'Pacing paused for ' + minutes + ' min.' : 'Pacing resumed.', 'ok');
refreshStatus();
} catch (e) { toastIn(el, e.status === 401 ? 'Token required — set it in the Start menu.' : e.message, 'err'); }
}
async function quickSave(el, patch) {
try {
const r = await api('/api/settings', { method:'POST', body: patch });
if (r.blocked && r.blocked.length) toastIn(el, 'Blocked by preset: ' + r.blocked.join('; '), 'warn');
else toastIn(el, 'Saved.', 'ok');
refreshStatus();
} catch (e) { toastIn(el, e.status === 401 ? 'Token required — set it in the Start menu.' : e.message, 'err'); }
}
function refreshStatusWin(el) {
if (!STATUS) return;
const s = STATUS;
const tiles = $('#stTiles', el); if (!tiles) return;
const st = s.stats || {};
tiles.innerHTML =
tile('Pacing', s.paused ? 'PAUSED' : (s.enabled ? 'ON' : 'OFF'), s.paused ? 'until ' + new Date(s.pausedUntil).toTimeString().slice(0,5) : (s.enabled ? 'layer active' : 'kill switch engaged')) +
tile('Mode', (s.effectiveMode || s.mode), 'configured: ' + s.mode + (s.quietNow ? ' · quiet hours' : '')) +
tile('Preset', s.preset, 'locks apply automatically') +
tile('Handled', st.handled || 0, 'messages processed') +
tile('Avg typing', fmtMs(st.avgTypingMs), 'per reply') +
tile('Business hours', s.open ? 'OPEN' : 'CLOSED', 'after-hours note: ' + (SETTINGS && SETTINGS.afterHours ? 'on' : 'off'));
const mk = s.mark || {};
$('#stMark', el).innerHTML = markBubble(mk, SETTINGS && SETTINGS.markStyle, SETTINGS && SETTINGS.markSub, SETTINGS && SETTINGS.markTime);
$('#stVer', el).textContent = s.version;
$('#stUp', el).textContent = fmtUptime(s.serverUptimeMs);
$('#stPreset', el).textContent = 'preset ' + s.preset;
}
function tile(k, v, s) {
return '<div class="tile"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(s || '') + '</div></div>';
}
function markBubble(mk, style, sub, withTime) {
if (!mk || !mk.display) return '<div class="hint">Watermark is off.</div>';
if (style === 'badge' || style === 'card') {
const subLine = (sub || 'Ladybug Mini · Ntandomods') + (withTime ? ' · ' + new Date().toTimeString().slice(0,5) : '');
return '<div class="wabub out"><div class="wacard"><img src="/logo.svg" alt=""><div><b>' + esc(mk.core) + '</b><small>' + esc(subLine) + '</small></div></div>Sample outgoing reply.<span class="tick">12:00 ✓✓</span></div>';
}
return '<div class="wabub out"><div class="marktext">' + esc(mk.display) + '</div>Sample outgoing reply.<span class="tick">12:00 ✓✓</span></div>';
}
function renderStats(el) {
$('.content', el).innerHTML =
'<div class="grid g2" id="statTiles"></div>' +
'<h2 class="sec">Pacing engine</h2>' +
'<div id="statBars"></div>' +
'<div class="row" style="margin-top:12px"><button class="btn" id="statRefresh">Refresh now</button></div>';
$('#statRefresh', el).addEventListener('click', refreshStatus);
refreshStatsWin(el);
}
function refreshStatsWin(el) {
if (!STATUS) return;
const st = STATUS.stats || {};
const box = $('#statTiles', el); if (!box) return;
box.innerHTML =
tile('Handled', st.handled || 0, 'commands paced') +
tile('Duplicates blocked', st.duplicates || 0, 'same id delivered twice') +
tile('Flood limited', st.limited || 0, 'over rate limit') +
tile('Read receipts', st.reads || 0, 'blue ticks sent') +
tile('Typed events', st.typed || 0, 'typing delays applied') +
tile('Typing time', fmtMs(st.typedMs || 0), 'total simulated typing') +
tile('Latency saved', fmtMs(st.savedMs || 0), 'elapsed time counted') +
tile('Bursts', st.bursts || 0, 'split replies') +
tile('Uptime', fmtUptime(st.uptimeMs), 'since process start') +
tile('Server up', fmtUptime(STATUS.serverUptimeMs), 'service uptime');
const max = Math.max(1, st.handled || 0, st.reads || 0, st.typed || 0, st.duplicates || 0, st.limited || 0);
const rows = [['Handled', st.handled || 0], ['Reads', st.reads || 0], ['Typed', st.typed || 0], ['Duplicates', st.duplicates || 0], ['Limited', st.limited || 0], ['Bursts', st.bursts || 0]];
$('#statBars', el).innerHTML = rows.map(([k, v]) =>
'<div style="margin-bottom:10px"><div class="row between"><span class="hint">' + k + '</span><span class="mono">' + v + '</span></div><div class="bar"><i style="width:' + Math.round(v / max * 100) + '%"></i></div></div>'
).join('');
}
/* ---------- settings ---------- */
async function ensureSettings() {
if (SETTINGS && SETTINGS.preset && SETTINGS.watermark !== undefined) return SETTINGS;
try {
const r = await api('/api/settings');
SETTINGS = r.settings; PRESETS = r.presets;
return SETTINGS;
} catch (e) {
if (e.status === 401) throw e;
// public status still has some info but not full settings
throw e;
}
}
async function renderSettings(el) {
const box = $('.content', el);
box.innerHTML = '<p class="hint">Loading settings…</p>';
let s;
try { s = await ensureSettings(); }
catch (e) {
box.innerHTML = '<div class="msg err" style="display:block">' + (e.status === 401 ? 'This server requires MICRO_TOKEN. Open the Start menu and save your token to view and change settings.' : 'Could not load settings: ' + esc(e.message)) + '</div>' +
'<div class="row" style="margin-top:12px"><input id="setTok" type="password" placeholder="Paste MICRO_TOKEN" style="flex:1;padding:8px 10px;border-radius:9px;border:1px solid var(--line);background:#00000040"><button class="btn primary" id="setTokBtn">Unlock</button></div>';
$('#setTokBtn', el).addEventListener('click', () => { saveToken($('#setTok', el).value); renderSettings(el); });
return;
}
const presetBtns = (STATUS && STATUS.presets || []).map(p =>
'<button class="btn ' + (s.preset === p.id ? 'primary' : '') + '" data-preset="' + esc(p.id) + '" title="' + esc(p.label) + '">' + esc(p.id) + '</button>'
).join('');
box.innerHTML =
'<h2 class="sec">Preset</h2>' +
'<div class="row" id="presetRow">' + presetBtns + '</div>' +
'<p class="hint" style="margin-top:6px" id="presetHint"></p>' +
'<h2 class="sec">Core pacing</h2>' +
'<div class="grid g2">' +
'<label class="f">Mode<select id="f_mode"><option value="fast">fast (cap ~1.2 s)</option><option value="natural">natural (cap ~6 s)</option></select></label>' +
'<label class="f">Flood limit (commands / 10 s, 0 = off)<input id="f_limit" type="number" min="0" max="60"></label>' +
'<label class="f">Per-chat limit (msgs / min, 0 = off)<input id="f_chatLimit" type="number" min="0" max="60"></label>' +
'</div>' +
'<div class="grid g3" style="margin-top:10px">' +
chk('enabled', 'Pacing enabled') + chk('read', 'Read receipts') + chk('typing', 'Typing indicator') +
chk('dedupe', 'Duplicate guard') + chk('audit', 'Audit trail') + chk('warmup', 'Warm-up ramp') +
'</div>' +
'<h2 class="sec">Quiet hours</h2>' +
'<div class="row"><label class="chk"><input type="checkbox" id="f_quiet_on"> Use quiet hours</label>' +
'<label class="f" style="flex-direction:row;align-items:center;gap:6px">from <input id="f_quiet_from" type="text" placeholder="23:00" style="width:78px"></label>' +
'<label class="f" style="flex-direction:row;align-items:center;gap:6px">to <input id="f_quiet_to" type="text" placeholder="06:00" style="width:78px"></label></div>' +
'<h2 class="sec">Business hours</h2>' +
'<div class="row"><label class="chk"><input type="checkbox" id="f_hours_on"> Use business hours</label>' +
'<label class="f" style="flex-direction:row;align-items:center;gap:6px">from <input id="f_hours_from" type="text" placeholder="09:00" style="width:78px"></label>' +
'<label class="f" style="flex-direction:row;align-items:center;gap:6px">to <input id="f_hours_to" type="text" placeholder="17:00" style="width:78px"></label>' +
'<label class="f" style="flex-direction:row;align-items:center;gap:6px">days <input id="f_hours_days" type="text" placeholder="1,2,3,4,5" style="width:110px"></label></div>' +
'<label class="f" style="margin-top:10px">After-hours note (one line, sent as reply outside hours)<input id="f_afterHours" type="text" maxlength="300"></label>' +
'<h2 class="sec">Advanced behaviour</h2>' +
'<div class="grid g2">' +
'<label class="f">Split minimum chars<input id="f_splitMin" type="number" min="80" max="1000"></label>' +
'<label class="f">Split max bubbles<input id="f_splitMax" type="number" min="2" max="5"></label>' +
'<label class="f">VIP numbers (comma separated)<input id="f_vip" type="text" placeholder="2637..., 2637..."></label>' +
'</div>' +
'<div class="grid g3" style="margin-top:10px">' + chk('split', 'Burst splitting') + chk('think', 'Thinking pause') + '</div>' +
'<h2 class="sec">Watermark</h2>' +
'<div class="grid g2">' +
'<label class="f">Tag text (max 60 chars)<input id="f_watermark" type="text" maxlength="60"></label>' +
'<label class="f">Font<select id="f_markFont">' + ['smallcaps','bold','mono','italic','plain','fullwidth','circled','serif','double'].map(v => '<option>' + v + '</option>').join('') + '</select></label>' +
'<label class="f">Frame<select id="f_markFrame">' + ['none','box','pill','line','brackets'].map(v => '<option>' + v + '</option>').join('') + '</select></label>' +
'<label class="f">Style<select id="f_markStyle"><option value="badge">badge (card)</option><option value="text">text (copyable)</option></select></label>' +
'<label class="f">Position<select id="f_markPos"><option value="top">top</option><option value="bottom">bottom</option></select></label>' +
'<label class="f">Badge subtitle<input id="f_markSub" type="text" maxlength="80"></label>' +
'<label class="f">Tap link (https only)<input id="f_link" type="url"></label>' +
'</div>' +
'<div class="grid g2" style="margin-top:10px">' + chk('markTime', 'Show time in tag') + chk('markInvisible', 'Invisible fingerprint') + '</div>' +
'<div class="row" style="margin-top:16px">' +
'<button class="btn primary" id="setSave">Save changes</button>' +
'<button class="btn" id="setReload">Reload</button>' +
'<span class="hint" id="setState"></span>' +
'</div>';
const val = (id) => $('#' + id, el).value;
const chkd = (id) => $('#' + id, el).checked;
$('#f_mode', el).value = s.mode; $('#f_limit', el).value = s.limit; $('#f_chatLimit', el).value = s.chatLimit;
['enabled','read','typing','dedupe','audit','warmup','split','think','markTime','markInvisible'].forEach(k => { $('#' + 'f_' + k, el).checked = !!s[k]; });
$('#f_quiet_on', el).checked = !!s.quiet;
if (s.quiet) { $('#f_quiet_from', el).value = s.quiet.from; $('#f_quiet_to', el).value = s.quiet.to; }
$('#f_hours_on', el).checked = !!s.hours;
if (s.hours) { $('#f_hours_from', el).value = s.hours.from; $('#f_hours_to', el).value = s.hours.to; $('#f_hours_days', el).value = (s.hours.days || []).join(','); }
$('#f_afterHours', el).value = s.afterHours || '';
$('#f_splitMin', el).value = s.splitMin; $('#f_splitMax', el).value = s.splitMax;
$('#f_vip', el).value = (s.vip || []).join(', ');
$('#f_watermark', el).value = s.watermark || '';
$('#f_markFont', el).value = s.markFont; $('#f_markFrame', el).value = s.markFrame;
$('#f_markStyle', el).value = s.markStyle === 'text' ? 'text' : 'badge';
$('#f_markPos', el).value = s.markPos || 'top';
$('#f_markSub', el).value = s.markSub || ''; $('#f_link', el).value = s.link || '';
const pInfo = (STATUS && STATUS.presets || []).find(p => p.id === s.preset);
$('#presetHint', el).textContent = pInfo ? pInfo.label + (pInfo.lock && pInfo.lock.length ? ' · locked: ' + pInfo.lock.join(', ') : '') : '';
$$('#presetRow .btn', el).forEach(b => b.addEventListener('click', async () => {
try {
const r = await api('/api/preset', { method:'POST', body:{ preset: b.dataset.preset } });
SETTINGS = r.settings; toastIn(el, 'Preset set to ' + b.dataset.preset + '.', 'ok');
refreshStatus(); renderSettings(el);
} catch (e) { toastIn(el, e.status === 401 ? 'Token required.' : e.message, 'err'); }
}));
$('#setReload', el).addEventListener('click', () => renderSettings(el));
$('#setSave', el).addEventListener('click', async () => {
const patch = {
mode: val('f_mode'), limit: Number(val('f_limit')), chatLimit: Number(val('f_chatLimit')),
enabled: chkd('f_enabled'), read: chkd('f_read'), typing: chkd('f_typing'), dedupe: chkd('f_dedupe'),
audit: chkd('f_audit'), warmup: chkd('f_warmup'),
quiet: chkd('f_quiet_on') ? { from: val('f_quiet_from') || '23:00', to: val('f_quiet_to') || '06:00' } : null,
hours: chkd('f_hours_on') ? { from: val('f_hours_from') || '09:00', to: val('f_hours_to') || '17:00', days: val('f_hours_days').split(',').map(x => Number(x.trim())).filter(Boolean) } : null,
afterHours: val('f_afterHours'),
split: chkd('f_split'), splitMin: Number(val('f_splitMin')), splitMax: Number(val('f_splitMax')),
think: chkd('f_think'),
vip: val('f_vip').split(',').map(x => x.replace(/\D/g, '')).filter(x => x.length >= 6),
watermark: val('f_watermark'), markFont: val('f_markFont'), markFrame: val('f_markFrame'),
markStyle: val('f_markStyle'), markPos: val('f_markPos'), markSub: val('f_markSub'),
link: val('f_link'), markTime: chkd('f_markTime'), markInvisible: chkd('f_markInvisible'),
};
try {
$('#setState', el).textContent = 'Saving…';
const r = await api('/api/settings', { method:'POST', body: patch });
SETTINGS = r.settings;
if (r.blocked && r.blocked.length) toastIn(el, 'Saved with preset locks: ' + r.blocked.join('; '), 'warn');
else toastIn(el, 'Settings saved.', 'ok');
$('#setState', el).textContent = '';
refreshStatus(); renderSettings(el);
} catch (e) {
$('#setState', el).textContent = '';
toastIn(el, e.status === 401 ? 'Token required — set it in the Start menu.' : e.message, 'err');
}
});
}
function chk(id, label) {
return '<label class="chk"><input type="checkbox" id="f_' + id + '"> ' + esc(label) + '</label>';
}
/* ---------- pacing lab ---------- */
function renderLab(el) {
$('.content', el).innerHTML =
'<label class="f">Sample reply<textarea id="labText" rows="3" style="resize:vertical">Hello! Thanks for reaching out. Your order is confirmed and will be delivered tomorrow morning.</textarea></label>' +
'<div class="grid g3" style="margin-top:10px">' +
'<label class="f">Mode<select id="labMode"><option value="fast">fast</option><option value="natural">natural</option></select></label>' +
'<label class="f">Elapsed work time (ms)<input id="labElapsed" type="number" min="0" max="60000" value="400"></label>' +
'<label class="chk" style="align-self:end"><input type="checkbox" id="labSplit"> Simulate burst split</label>' +
'</div>' +
'<div class="row" style="margin-top:12px"><button class="btn primary" id="labRun">Run simulation</button><span class="hint">Uses live server pacing rules. No message is sent.</span></div>' +
'<div id="labOut" style="margin-top:14px"></div>';
$('#labRun', el).addEventListener('click', async () => {
const out = $('#labOut', el);
out.innerHTML = '<p class="hint">Calculating…</p>';
try {
const r = await api('/api/simulate', { method:'POST', body: {
text: $('#labText', el).value, mode: $('#labMode', el).value,
elapsedMs: Number($('#labElapsed', el).value) || 0, split: $('#labSplit', el).checked
}});
const total = Math.max(1, r.readDelayMs + r.typingMs);
out.innerHTML =
'<div class="grid g3">' +
tile('Read delay', fmtMs(r.readDelayMs), 'before blue ticks') +
tile('Typing target', fmtMs(r.typingMs), r.profile.cps + ' chars/sec') +
tile('Wait before send', fmtMs(r.waitMs), r.waitMs === 0 ? 'no added latency' : 'after ' + r.elapsedMs + ' ms work') +
'</div>' +
'<h2 class="sec">Timeline</h2>' +
'<div class="timeline">' +
'<div class="a" style="width:' + (r.readDelayMs / total * 100) + '%">read</div>' +
'<div class="b" style="width:' + (r.typingMs / total * 100) + '%">typing ' + fmtMs(r.typingMs) + '</div>' +
'</div>' +
'<div class="row between"><span class="hint">Mode <b>' + esc(r.mode) + '</b>' + (r.quietNow ? ' (quiet hours active)' : '') + '</span><span class="hint">' + (r.think ? 'thinking pause at >1.5 s' : 'straight typing') + ' · gap ' + r.gapMs + ' ms</span></div>' +
(r.chunks && r.chunks.length > 1 ? '<h2 class="sec">Burst split (' + r.chunks.length + ' bubbles)</h2>' + r.chunks.map((c, i) =>
'<div class="tile" style="margin-bottom:8px"><div class="row between"><b>Bubble ' + (i+1) + '</b><span class="mono">' + fmtMs(c.typingMs) + '</span></div><div class="hint" style="margin-top:4px">' + esc(c.text) + '</div></div>').join('') +
'<p class="hint">Total typing across bubbles: ' + fmtMs(r.totalTypingMs) + '</p>' : '');
} catch (e) {
out.innerHTML = '<div class="msg err" style="display:block">' + (e.status === 401 ? 'Token required for simulation.' : esc(e.message)) + '</div>';
}
});
$('#labRun', el).click();
}
/* ---------- watermark studio ---------- */
async function renderMarkWin(el) {
let s = {};
try { s = await ensureSettings(); } catch(e) { s = STATUS || {}; }
let meta = { themes: ['classic','premium','luxury','neon','minimal','verified','bank'], fonts: ['smallcaps','bold','mono','italic','serif','script','fraktur','bubble','square','tiny','inverted','wide','circled','fullwidth','leet','plain'], frames: ['none','box','double','heavy','rounded','star','sparkle','brackets','corners','tech','dotted','wave','fire','pill','line'], dividers: ['none','line','dots','stars','double','wave'] };
try { const r = await api('/api/mark-preview', { method:'POST', body:{ patch:{} } }); if (r.themes) meta = { themes: r.themes, fonts: r.fonts, frames: r.frames, dividers: r.dividers }; } catch (_) {}
const opts = (arr, v) => arr.map(x => '<option value="' + esc(x) + '"' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>').join('');
$('.content', el).innerHTML =
'<h2 class="sec">Premium watermark</h2>' +
'<div class="grid g2">' +
'<label class="chk" style="align-self:end"><input type="checkbox" id="pmOn"> Enable premium watermark</label>' +
'<label class="f">Theme preset<select id="pmTheme">' + opts(meta.themes, s.pmTheme || 'premium') + '</select></label>' +
'</div>' +
'<div class="row" style="margin-top:8px"><button class="btn" id="pmThemeApply">Apply theme preset</button><span class="hint">Applies the theme to every field below and turns premium on.</span></div>' +
'<div class="grid g2" style="margin-top:10px">' +
'<label class="f">Tag text (blank uses main watermark)<input id="pmTitle" type="text" maxlength="60"></label>' +
'<label class="f">Emoji badge<input id="pmEmoji" type="text" maxlength="8"></label>' +
'<label class="f">Font<select id="pmFont">' + opts(meta.fonts, s.pmFont || 'bold') + '</select></label>' +
'<label class="f">Frame<select id="pmFrame">' + opts(meta.frames, s.pmFrame || 'star') + '</select></label>' +
'<label class="f">Badge style<select id="pmBadge"><option value="card">card (premium badge)</option><option value="text">text (copyable)</option><option value="tail">tail (small, beside the time)</option></select></label>' +
'<label class="f">Divider<select id="pmDivider">' + opts(meta.dividers, s.pmDivider || 'stars') + '</select></label>' +
'<label class="f">Tagline (card subtitle)<input id="pmTagline" type="text" maxlength="80"></label>' +
'<label class="f">Signature footer<input id="pmSignature" type="text" maxlength="80"></label>' +
'<label class="f">Tap link (https)<input id="pmLink" type="url" maxlength="300"></label>' +
'</div>' +
'<div class="grid g3" style="margin-top:10px">' +
'<label class="chk"><input type="checkbox" id="pmTime"> Clock stamp</label>' +
'<label class="chk"><input type="checkbox" id="pmDate"> Date stamp</label>' +
'<label class="chk"><input type="checkbox" id="pmVerify"> Verified mark</label>' +
'<label class="chk"><input type="checkbox" id="pmBold"> Bold tag</label>' +
'<label class="chk"><input type="checkbox" id="pmUpper"> UPPERCASE</label>' +
'</div>' +
'<h2 class="sec">Premium preview</h2>' +
'<div class="waprev" id="mkPrev"></div>' +
'<div class="row" style="margin-top:12px"><button class="btn primary" id="mkApply">Apply to bot</button><button class="btn" id="mkCopy">Copy tag</button><span class="hint" id="mkState"></span></div>' +
'<details style="margin-top:14px"><summary class="hint" style="cursor:pointer">Classic watermark settings (used when premium is off)</summary>' +
'<div class="grid g2" style="margin-top:10px">' +
'<label class="f">Tag text<input id="mkText" type="text" maxlength="60"></label>' +
'<label class="f">Font<select id="mkFont">' + ['smallcaps','bold','mono','italic','plain','fullwidth','circled','serif','double'].map(v => '<option>' + v + '</option>').join('') + '</select></label>' +
'<label class="f">Frame<select id="mkFrame">' + ['none','box','pill','line','brackets'].map(v => '<option>' + v + '</option>').join('') + '</select></label>' +
'<label class="f">Style<select id="mkStyle"><option value="badge">badge (card)</option><option value="text">text (copyable)</option></select></label>' +
'<label class="f">Position<select id="mkPos"><option value="top">top</option><option value="bottom">bottom</option></select></label>' +
'<label class="f">Subtitle<input id="mkSub" type="text" maxlength="80"></label>' +
'</div>' +
'<div class="grid g2" style="margin-top:10px">' +
'<label class="chk"><input type="checkbox" id="mkTime"> Show time</label>' +
'<label class="chk"><input type="checkbox" id="mkInv"> Invisible fingerprint</label>' +
'</div></details>';
const setv = (id, v) => { const n = $('#' + id, el); if (n) n.value = v == null ? '' : v; };
const setc = (id, v) => { const n = $('#' + id, el); if (n) n.checked = !!v; };
setc('pmOn', s.pmEnabled);
setv('pmTheme', s.pmTheme || 'premium');
setv('pmTitle', s.pmTitle || '');
setv('pmEmoji', s.pmEmoji == null ? '🪶' : s.pmEmoji);
setv('pmFont', s.pmFont || 'bold');
setv('pmFrame', s.pmFrame || 'star');
setv('pmBadge', ['text', 'tail'].includes(s.pmBadge) ? s.pmBadge : 'card');
setv('pmDivider', s.pmDivider || 'stars');
setv('pmTagline', s.pmTagline || '');
setv('pmSignature', s.pmSignature || '');
setv('pmLink', s.pmLink || '');
setc('pmTime', s.pmTime); setc('pmDate', s.pmDate); setc('pmVerify', s.pmVerify); setc('pmBold', s.pmBold); setc('pmUpper', s.pmUpper);
setv('mkText', s.watermark || ''); setv('mkFont', s.markFont || 'smallcaps'); setv('mkFrame', s.markFrame || 'none');
setv('mkStyle', s.markStyle === 'text' ? 'text' : 'badge'); setv('mkPos', s.markPos || 'top'); setv('mkSub', s.markSub || '');
setc('mkTime', s.markTime); setc('mkInv', s.markInvisible);
const patch = () => ({
pmEnabled: $('#pmOn', el).checked, pmTheme: $('#pmTheme', el).value, pmTitle: $('#pmTitle', el).value,
pmEmoji: $('#pmEmoji', el).value, pmFont: $('#pmFont', el).value, pmFrame: $('#pmFrame', el).value,
pmBadge: $('#pmBadge', el).value, pmDivider: $('#pmDivider', el).value, pmTagline: $('#pmTagline', el).value,
pmSignature: $('#pmSignature', el).value, pmLink: $('#pmLink', el).value,
pmTime: $('#pmTime', el).checked, pmDate: $('#pmDate', el).checked, pmVerify: $('#pmVerify', el).checked,
pmBold: $('#pmBold', el).checked, pmUpper: $('#pmUpper', el).checked,
watermark: $('#mkText', el).value, markFont: $('#mkFont', el).value, markFrame: $('#mkFrame', el).value,
markStyle: $('#mkStyle', el).value, markPos: $('#mkPos', el).value, markSub: $('#mkSub', el).value,
markTime: $('#mkTime', el).checked, markInvisible: $('#mkInv', el).checked
});
let timer = null;
const preview = () => {
clearTimeout(timer);
timer = setTimeout(async () => {
try {
const r = await api('/api/mark-preview', { method:'POST', body:{ patch: patch() } });
const pm = r.premium || {};
if (pm.enabled) {
if (pm.badge === 'card') {
const sub = [pm.tagline, pm.time ? new Date().toTimeString().slice(0,5) : '', pm.date ? new Date().toISOString().slice(0,10) : '', pm.verify ? 'Verified' : ''].filter(Boolean).join(' · ');
$('#mkPrev', el).innerHTML = '<div class="wabub out"><div class="wacard"><img src="/logo.svg" alt=""><div><b>' + esc(pm.title) + '</b><small>' + esc(sub) + '</small></div></div>Sample outgoing reply.' + (pm.signature ? '<div style="margin-top:8px;font-size:11.5px;color:#9fb0b8">' + esc(pm.divider && pm.divider !== 'none' ? pm.divider + '\n' : '') + esc(pm.signature) + '</div>' : '') + '<span class="tick">12:00 ✓✓</span></div>';
} else {
$('#mkPrev', el).innerHTML = '<div class="wabub out"><div class="marktext">' + esc(pm.display) + '</div>' + (pm.divider && pm.divider !== 'none' ? '<div class="hint" style="margin:4px 0">' + esc(pm.divider) + '</div>' : '') + 'Sample outgoing reply.' + (pm.signature ? '<div style="margin-top:8px;font-size:11.5px;color:#9fb0b8">' + esc(pm.signature) + '</div>' : '') + '<span class="tick">12:00 ✓✓</span></div>';
}
} else {
$('#mkPrev', el).innerHTML = markBubble({ core: r.core, display: r.display }, r.style, r.sub, r.time);
}
} catch (e) {
$('#mkPrev', el).innerHTML = '<div class="hint">' + (e.status === 401 ? 'Set token to preview custom styles.' : esc(e.message)) + '</div>';
}
}, 180);
};
$$('input,select', el).forEach(i => i.addEventListener('input', preview));
$('#pmThemeApply', el).addEventListener('click', async () => {
try {
const r = await api('/api/mark-theme', { method:'POST', body:{ theme: $('#pmTheme', el).value } });
const ns = r.settings || {};
setc('pmOn', true); setv('pmTheme', ns.pmTheme || $('#pmTheme', el).value);
setv('pmEmoji', ns.pmEmoji || ''); setv('pmFont', ns.pmFont || 'bold'); setv('pmFrame', ns.pmFrame || 'star');
setv('pmBadge', ['text', 'tail'].includes(ns.pmBadge) ? ns.pmBadge : 'card'); setv('pmDivider', ns.pmDivider || 'stars');
setv('pmTagline', ns.pmTagline || ''); setv('pmSignature', ns.pmSignature || '');
setc('pmTime', ns.pmTime); setc('pmDate', ns.pmDate); setc('pmVerify', ns.pmVerify); setc('pmBold', ns.pmBold); setc('pmUpper', ns.pmUpper);
$('#mkState', el).textContent = 'Theme applied: ' + ($('#pmTheme', el).value); preview(); refreshStatus();
} catch (e) { $('#mkState', el).textContent = e.status === 401 ? 'Token required.' : e.message; }
});
preview();
$('#mkCopy', el).addEventListener('click', async () => {
const txt = $('#mkPrev b', el) ? $('#mkPrev b', el).textContent : ($('.marktext', el) ? $('.marktext', el).textContent : '');
try { await navigator.clipboard.writeText(txt); $('#mkState', el).textContent = 'Copied.'; } catch(_) { $('#mkState', el).textContent = 'Copy failed.'; }
});
$('#mkApply', el).addEventListener('click', async () => {
try {
await api('/api/settings', { method:'POST', body: patch() });
$('#mkState', el).textContent = 'Applied.'; refreshStatus();
} catch (e) { $('#mkState', el).textContent = e.status === 401 ? 'Token required.' : e.message; }
});
}
/* ---------- whatsapp demo ---------- */
function renderDemo(el) {
$('.content', el).innerHTML =
'<div class="waprev" style="max-width:none">' +
'<div style="display:flex;align-items:center;gap:9px;padding-bottom:10px;border-bottom:1px solid var(--line);margin-bottom:10px"><img src="/logo.svg" style="width:34px;height:34px;border-radius:50%"><div><b>Ladybug Bot</b><div class="hint" id="demoPresence">online</div></div></div>' +
'<div id="demoChat" style="display:flex;flex-direction:column;gap:8px;min-height:330px;max-height:360px;overflow:auto"></div>' +
'<div class="row" style="margin-top:12px"><input id="demoInput" type="text" placeholder="Type a message to the bot…" style="flex:1;padding:9px 11px;border-radius:10px;border:1px solid var(--line);background:#00000040"><button class="btn primary" id="demoSend">Send</button></div>' +
'</div>' +
'<p class="hint" style="margin-top:8px">This uses the live /plan endpoint to show how a reply would be paced and watermarked. Nothing is sent to WhatsApp.</p>';
const chat = $('#demoChat', el);
const add = (html) => { const d = document.createElement('div'); d.innerHTML = html; chat.appendChild(d.firstElementChild); chat.scrollTop = chat.scrollHeight; return d.firstElementChild; };
add('<div class="wabub in">Hi, is my order ready?</div>');
const send = async () => {
const input = $('#demoInput', el); const text = input.value.trim(); if (!text) return;
input.value = ''; add('<div class="wabub in">' + esc(text) + '</div>');
let plan;
try { plan = await api('/api/plan', { method:'POST', body:{ text: 'Got it — ' + text + ' Let me check that for you right away.', elapsedMs: 250 } }); }
catch (e) { add('<div class="msg err" style="display:block">' + (e.status === 401 ? 'Token required for /plan.' : esc(e.message)) + '</div>'); return; }
$('#demoPresence', el).textContent = 'typing…';
const typing = add('<div class="wabub in" style="width:auto"><span class="dots"><i></i><i></i><i></i></span></div>');
await new Promise(r => setTimeout(r, Math.min(plan.readDelayMs, 2000)));
$('#demoPresence', el).textContent = 'online';
await new Promise(r => setTimeout(r, Math.min(plan.waitMs, 6000)));
typing.remove();
const mk = STATUS && STATUS.mark || { display: '' };
const reply = 'Got it — ' + text + ' Let me check that for you right away.';
if (mk.display) {
const s = SETTINGS || {};
if (s.markStyle === 'badge' || s.markStyle === 'card') {
add('<div class="wabub out"><div class="wacard"><img src="/logo.svg" alt=""><div><b>' + esc(mk.core) + '</b><small>' + esc(s.markSub || 'Ladybug Mini · Ntandomods') + '</small></div></div>' + esc(reply) + '<span class="tick">' + new Date().toTimeString().slice(0,5) + ' ✓✓</span></div>');
} else {
add('<div class="wabub out"><div class="marktext">' + esc(mk.display) + '</div>' + esc(reply) + '<span class="tick">' + new Date().toTimeString().slice(0,5) + ' ✓✓</span></div>');
}
} else {
add('<div class="wabub out">' + esc(reply) + '<span class="tick">' + new Date().toTimeString().slice(0,5) + ' ✓✓</span></div>');
}
};
$('#demoSend', el).addEventListener('click', send);
$('#demoInput', el).addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
}
/* ---------- MCP ---------- */
async function renderMcp(el) {
$('.content', el).innerHTML =
'<p class="hint" style="margin-bottom:10px">Connect Model Context Protocol servers (stdio). Configure with <code>RAPIDAPI_API_KEY</code> env, <code>data/mcp.json</code>, or paste a config below.</p>' +
'<div class="row"><button class="btn primary" id="mcpConnectAll">Connect all</button><button class="btn" id="mcpRefresh">Refresh</button></div>' +
'<div id="mcpList" style="margin-top:12px"></div>' +
'<h2 class="sec">Call a tool</h2>' +
'<div class="grid g2"><label class="f">Server<input id="mcpSrv" type="text" placeholder="server name"></label><label class="f">Tool<input id="mcpTool" type="text" placeholder="tool name"></label></div>' +
'<label class="f" style="margin-top:8px">Arguments (JSON)<textarea id="mcpArgs" rows="3" placeholder=\'{"query":"weather in Harare"}\'>{"text":"hello"}</textarea></label>' +
'<div class="row" style="margin-top:8px"><button class="btn primary" id="mcpCall">Call tool</button></div>' +
'<pre class="code" id="mcpOut" style="margin-top:10px;display:none"></pre>' +
'<h2 class="sec">Add server config</h2>' +
'<label class="f">JSON config<textarea id="mcpCfg" rows="5" placeholder=\'{"mcpServers":{"name":{"command":"npx","args":["mcp-remote","https://..."]}}}\'></textarea></label>' +
'<div class="row" style="margin-top:8px"><button class="btn" id="mcpSave">Save config</button></div>';
const load = async () => {
try {
const r = await api('/api/mcp');
const list = r.servers || [];
$('#mcpList', el).innerHTML = list.length ? list.map(x => '<div class="sres" style="cursor:default"><div class="ico">🧩</div><div class="main"><div class="ttl">' + esc(x.name) + '<span class="badge">' + esc(x.status) + '</span></div><div class="snip">' + esc((x.args || []).join(' ')) + '</div>' + (x.error ? '<div class="snip" style="color:var(--red)">' + esc(x.error) + '</div>' : '') + (x.tools && x.tools.length ? '<div class="chips" style="margin-top:6px">' + x.tools.map(t => '<button class="chipbtn" data-srv="' + esc(x.name) + '" data-tool="' + esc(t.name) + '">' + esc(t.name) + '</button>').join('') + '</div>' : '') + '</div><div class="row"><button class="btn" data-conn="' + esc(x.name) + '">Connect</button><button class="btn" data-disc="' + esc(x.name) + '">Disconnect</button></div></div>').join('') : '<p class="hint">No MCP servers configured. Set RAPIDAPI_API_KEY on the service or paste a config below.</p>';
$$('[data-conn]', el).forEach(b => b.addEventListener('click', async () => { try { toastIn(el, 'Connecting ' + b.dataset.conn + '…', 'ok'); await api('/api/mcp/connect', { method:'POST', body:{ name: b.dataset.conn } }); load(); } catch (e) { toastIn(el, e.status === 401 ? 'Token required.' : e.message, 'err'); } }));
$$('[data-disc]', el).forEach(b => b.addEventListener('click', async () => { try { await api('/api/mcp/disconnect', { method:'POST', body:{ name: b.dataset.disc } }); load(); } catch (e) { toastIn(el, e.message, 'err'); } }));
$$('.chipbtn[data-tool]', el).forEach(b => b.addEventListener('click', () => { $('#mcpSrv', el).value = b.dataset.srv; $('#mcpTool', el).value = b.dataset.tool; }));
} catch (e) {
$('#mcpList', el).innerHTML = '<div class="msg err" style="display:block">' + (e.status === 401 ? 'Token required for MCP.' : esc(e.message)) + '</div>';
}
};
$('#mcpRefresh', el).addEventListener('click', load);
$('#mcpConnectAll', el).addEventListener('click', async () => { try { await api('/api/mcp/connect', { method:'POST', body:{} }); toastIn(el, 'Connected.', 'ok'); load(); } catch (e) { toastIn(el, e.status === 401 ? 'Token required.' : e.message, 'err'); } });
$('#mcpCall', el).addEventListener('click', async () => {
const out = $('#mcpOut', el);
try {
let args = {};
const raw = $('#mcpArgs', el).value.trim();
if (raw) args = JSON.parse(raw);
const r = await api('/api/mcp/call', { method:'POST', body:{ server: $('#mcpSrv', el).value.trim(), tool: $('#mcpTool', el).value.trim(), arguments: args } });
out.style.display = 'block'; out.textContent = JSON.stringify(r.result, null, 2);
} catch (e) { out.style.display = 'block'; out.textContent = 'Error: ' + (e.status === 401 ? 'token required' : e.message); }
});
$('#mcpSave', el).addEventListener('click', async () => {
try { const cfg = JSON.parse($('#mcpCfg', el).value); await api('/api/mcp/config', { method:'POST', body: cfg }); toastIn(el, 'Config saved.', 'ok'); load(); }
catch (e) { toastIn(el, 'Invalid JSON or save failed: ' + e.message, 'err'); }
});
load();
}

/* ---------- automations + webhooks ---------- */
async function renderAutomations(el) {
$('.content', el).innerHTML =
'<h2 class="sec">Timed actions</h2>' +
'<div class="grid g2">' +
'<label class="f">Name<input id="auName" type="text" placeholder="Night pause"></label>' +
'<label class="f">Time (24h HH:MM)<input id="auAt" type="time" value="22:00"></label>' +
'<label class="f">Days (1=Mon … 7=Sun, comma)<input id="auDays" type="text" value="1,2,3,4,5,6,7"></label>' +
'<label class="f">Action<select id="auType"><option value="pause">pause (minutes)</option><option value="resume">resume</option><option value="mode">mode (fast/natural)</option><option value="preset">preset</option><option value="chatMode">chat mode</option></select></label>' +
'<label class="f">Value<input id="auValue" type="text" placeholder="minutes for pause, fast/natural, preset name, or chat number"></label>' +
'<label class="f">Chat mode (only chatMode)<select id="auChatMode"><option value="">—</option><option value="fast">fast</option><option value="natural">natural</option><option value="off">off</option><option value="reset">reset</option></select></label>' +
'</div>' +
'<div class="row" style="margin-top:10px"><button class="btn primary" id="auAdd">Add rule</button><button class="btn" id="auRefresh">Refresh</button></div>' +
'<div id="auList" style="margin-top:12px"></div>' +
'<h2 class="sec">Webhooks</h2>' +
'<div class="row"><input id="whUrl" type="url" placeholder="https://example.com/hook" style="flex:1;min-width:160px;padding:8px 10px;border-radius:9px;border:1px solid var(--line);background:#00000040"><input id="whEvents" type="text" placeholder="events: * or pause,preset.change" style="flex:1;min-width:150px;padding:8px 10px;border-radius:9px;border:1px solid var(--line);background:#00000040"><button class="btn primary" id="whAdd">Add webhook</button></div>' +
'<p class="hint" style="margin-top:6px">Deliveries are POSTed as JSON with <code>X-Micro-Signature: sha256=…</code> (HMAC of the body with the webhook secret). Events: settings.change, preset.change, pause, resume, chat.mode, watermark, automation.run, test.</p>' +
'<div id="whList" style="margin-top:10px"></div>';
const load = async () => {
try {
const a = await api('/api/automations');
const w = await api('/api/webhooks');
$('#auList', el).innerHTML = a.automations.length
? a.automations.map(r => '<div class="sres" style="cursor:default"><div class="ico">⏰</div><div class="main"><div class="ttl">' + esc(r.name) + '<span class="badge">' + esc(r.action.type) + '</span></div><div class="snip">' + esc(r.at) + ' · days ' + esc((r.days || []).join(',')) + (r.action.value ? ' · ' + esc(r.action.value) : '') + (r.action.minutes ? ' · ' + r.action.minutes + ' min' : '') + '</div></div><div class="row"><button class="btn" data-run="' + esc(r.id) + '">Run now</button><button class="btn danger" data-del="' + esc(r.id) + '">Delete</button></div></div>').join('')
: '<p class="hint">No timed rules yet.</p>';
$('#whList', el).innerHTML = w.webhooks.length
? w.webhooks.map(x => '<div class="sres" style="cursor:default"><div class="ico">🪝</div><div class="main"><div class="ttl">' + esc(x.url) + '<span class="badge">' + (x.enabled ? 'on' : 'off') + '</span></div><div class="snip">events: ' + esc((x.events || []).join(', ')) + ' · secret ' + esc(x.secret) + '</div></div><div class="row"><button class="btn" data-wtest="' + esc(x.id) + '">Send test</button><button class="btn danger" data-wdel="' + esc(x.id) + '">Delete</button></div></div>').join('')
: '<p class="hint">No webhooks yet.</p>';
$$('[data-del]', el).forEach(b => b.addEventListener('click', async () => { try { await api('/api/automations?id=' + encodeURIComponent(b.dataset.del), { method:'DELETE' }); toastIn(el, 'Rule deleted.', 'ok'); load(); } catch (e) { toastIn(el, e.message, 'err'); } }));
$$('[data-run]', el).forEach(b => b.addEventListener('click', async () => { try { await api('/api/automations/run', { method:'POST', body:{ id: b.dataset.run } }); toastIn(el, 'Rule ran.', 'ok'); refreshStatus(); } catch (e) { toastIn(el, e.message, 'err'); } }));
$$('[data-wdel]', el).forEach(b => b.addEventListener('click', async () => { try { await api('/api/webhooks?id=' + encodeURIComponent(b.dataset.wdel), { method:'DELETE' }); toastIn(el, 'Webhook deleted.', 'ok'); load(); } catch (e) { toastIn(el, e.message, 'err'); } }));
$$('[data-wtest]', el).forEach(b => b.addEventListener('click', async () => { try { const r = await api('/api/webhooks/test', { method:'POST', body:{ id: b.dataset.wtest } }); toastIn(el, r.ok ? 'Test delivered (HTTP ' + r.status + ').' : ('Test failed: ' + (r.error || r.status)), r.ok ? 'ok' : 'err'); load(); } catch (e) { toastIn(el, e.message, 'err'); } }));
} catch (e) {
$('#auList', el).innerHTML = '<div class="msg err" style="display:block">' + (e.status === 401 ? 'Token required for automations.' : esc(e.message)) + '</div>';
}
};
$('#auAdd', el).addEventListener('click', async () => {
const type = $('#auType', el).value;
const value = $('#auValue', el).value.trim();
const action = { type };
if (type === 'pause') action.minutes = Number(value) || 60;
else if (type === 'mode' || type === 'preset') action.value = value;
else if (type === 'chatMode') { action.chat = value; action.value = $('#auChatMode', el).value; }
const days = $('#auDays', el).value.split(',').map(x => Number(x.trim())).filter(Boolean);
try {
await api('/api/automations', { method:'POST', body:{ name: $('#auName', el).value || (type + ' at ' + $('#auAt', el).value), at: $('#auAt', el).value, days, action } });
toastIn(el, 'Rule added.', 'ok'); load();
} catch (e) { toastIn(el, e.status === 401 ? 'Token required.' : e.message, 'err'); }
});
$('#whAdd', el).addEventListener('click', async () => {
const url = $('#whUrl', el).value.trim();
const ev = $('#whEvents', el).value.trim();
const events = !ev || ev === '*' ? ['*'] : ev.split(',').map(x => x.trim()).filter(Boolean);
try {
const r = await api('/api/webhooks', { method:'POST', body:{ url, events } });
toastIn(el, 'Webhook added. Secret: ' + r.webhook.secret, 'ok'); load();
} catch (e) { toastIn(el, e.status === 401 ? 'Token required.' : e.message, 'err'); }
});
$('#auRefresh', el).addEventListener('click', load);
load();
}

/* ---------- health ---------- */
function renderDoctor(el) {
$('.content', el).innerHTML =
'<div id="docTop"></div>' +
'<h2 class="sec">Per-chat overrides</h2>' +
'<div class="row"><input id="docChat" type="text" placeholder="2637... or jid" style="flex:1;min-width:120px;padding:8px 10px;border-radius:9px;border:1px solid var(--line);background:#00000040"><select id="docMode" style="padding:8px 10px;border-radius:9px;border:1px solid var(--line);background:#00000040"><option value="fast">fast</option><option value="natural">natural</option><option value="off">off</option><option value="reset">reset</option></select><button class="btn primary" id="docApply">Apply</button></div>' +
'<div id="docChats" style="margin-top:10px"></div>' +
'<h2 class="sec">Backup</h2>' +
'<div class="row"><button class="btn" id="docExport">Download settings JSON</button><button class="btn" id="docImportBtn">Import JSON</button><input id="docImportFile" type="file" accept="application/json,.json" style="display:none"></div>' +
'<p class="hint" style="margin-top:6px">The install salt is never exported. Importing restores pacing, watermark, preset and pause state; preset locks still apply.</p>' +
'<div class="row" style="margin-top:12px"><button class="btn" id="docRefresh">Re-run health check</button></div>';
$('#docRefresh', el).addEventListener('click', () => refreshDoctorWin(el));
$('#docApply', el).addEventListener('click', async () => {
try {
await api('/api/chat-mode', { method:'POST', body:{ chat: $('#docChat', el).value, mode: $('#docMode', el).value } });
toastIn(el, 'Chat override saved.', 'ok'); refreshDoctorWin(el); refreshStatus();
} catch (e) { toastIn(el, e.status === 401 ? 'Token required.' : e.message, 'err'); }
});
$('#docExport', el).addEventListener('click', async () => {
try {
const data = await api('/api/export');
const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'micro-settings.json'; a.click();
setTimeout(() => URL.revokeObjectURL(a.href), 2000);
toastIn(el, 'Backup downloaded.', 'ok');
} catch (e) { toastIn(el, e.status === 401 ? 'Token required.' : e.message, 'err'); }
});
$('#docImportBtn', el).addEventListener('click', () => $('#docImportFile', el).click());
$('#docImportFile', el).addEventListener('change', async (ev) => {
const f = ev.target.files && ev.target.files[0]; if (!f) return;
try {
const text = await f.text();
const r = await api('/api/import', { method:'POST', body: JSON.parse(text) });
toastIn(el, r.blocked && r.blocked.length ? 'Imported with locks: ' + r.blocked.join('; ') : 'Settings imported.', r.blocked && r.blocked.length ? 'warn' : 'ok');
refreshStatus(); refreshDoctorWin(el);
} catch (e) { toastIn(el, e.status === 401 ? 'Token required.' : ('Import failed: ' + e.message), 'err'); }
ev.target.value = '';
});
refreshDoctorWin(el);
}
async function refreshDoctorWin(el) {
if (!$('#docTop', el)) return;
try {
const d = await api('/api/doctor');
const info = d.info || {};
const warn = (d.warnings || []).length
? (d.warnings || []).map(w => '<div class="msg warn" style="display:block;margin-top:6px">⚠️ ' + esc(w) + '</div>').join('')
: '<div class="msg ok" style="display:block">✅ No warnings — Micro is healthy.</div>';
const st = info.stats || {};
$('#docTop', el).innerHTML = warn +
'<div class="grid g3" style="margin-top:10px">' +
tile('Status', d.ok ? 'HEALTHY' : 'CHECK', (d.warnings || []).length + ' warning(s)') +
tile('Paused', info.paused ? 'YES' : 'NO', info.paused ? 'until ' + new Date(info.pausedUntil).toTimeString().slice(0,5) : 'pacing active') +
tile('Mode', info.effectiveMode || info.mode || '—', 'configured ' + (info.mode || '—')) +
tile('Preset', info.preset || '—', 'locks enforced') +
tile('Handled', st.handled || 0, 'messages paced') +
tile('Autopilot', info.autopilot ? (info.autopilot.stats.healed || 0) + ' healed' : 'n/a', info.autopilot ? (info.autopilot.stats.fallbacks || 0) + ' fallbacks' : 'server only') +
'</div>';
const overrides = info.chatOverrides || [];
$('#docChats', el).innerHTML = overrides.length
? overrides.map(o => '<span class="pill" style="margin:0 6px 6px 0">' + esc(o.key) + ' → ' + esc(o.mode) + '</span>').join('')
: '<p class="hint">No per-chat overrides. Use the form above to set fast, natural or off for one chat.</p>';
} catch (e) {
$('#docTop', el).innerHTML = '<div class="msg err" style="display:block">' + (e.status === 401 ? 'Token required for the health check.' : esc(e.message)) + '</div>';
}
}

/* ---------- audit log ---------- */
function renderAudit(el) {
$('.content', el).innerHTML =
'<div class="row between" style="margin-bottom:10px"><span class="hint">Metadata only — never message text or phone numbers.</span><button class="btn" id="audRefresh">Refresh</button></div>' +
'<div id="audBox"><p class="hint">Loading…</p></div>';
const load = async () => {
const box = $('#audBox', el);
try {
const r = await api('/api/audit?n=40');
if (!r.events || !r.events.length) { box.innerHTML = '<p class="hint">No audit events yet. Enable the audit trail in Control Panel or a preset with audit on.</p>'; return; }
box.innerHTML = '<table class="t"><thead><tr><th>Time</th><th>Event</th><th>Details</th></tr></thead><tbody>' +
r.events.slice().reverse().map(ev => '<tr><td class="mono">' + esc(new Date(ev.t || ev.time || ev.at || Date.now()).toLocaleString()) + '</td><td><b>' + esc(ev.e || ev.event || ev.type || 'event') + '</b></td><td class="mono">' + esc(JSON.stringify(ev).slice(0, 140)) + '</td></tr>').join('') +
'</tbody></table>';
} catch (e) {
box.innerHTML = '<div class="msg err" style="display:block">' + (e.status === 401 ? 'Token required to read the audit log.' : esc(e.message)) + '</div>';
}
};
$('#audRefresh', el).addEventListener('click', load);
load();
}
/* ---------- commands reference ---------- */
function renderCommands(el) {
const cmds = [
['.human on | off', 'Enable or disable the pacing layer'],
['.human fast | natural', 'Switch pacing speed'],
['.human read on | off', 'Read receipts (blue ticks)'],
['.human typing on | off', 'Typing indicator'],
['.human dedupe on | off', 'Duplicate delivery guard'],
['.human limit N', 'Flood limit per sender per 10 s (0 = off)'],
['.human quiet HH:MM HH:MM', 'Quiet hours use natural pacing at night'],
['.human quiet off', 'Clear quiet hours'],
['.human preset advanced|personal|business|regulated', 'Apply a service preset (owner only)'],
['.human hours 09:00 17:00 weekdays', 'Business hours (also daily, weekends, mon,wed,fri; hours off)'],
['.human afterhours <text>', 'After-hours auto note (afterhours off removes it)'],
['.human audit', 'Show recent audit events; audit on|off'],
['.human stats', 'Show pacing statistics in chat'],
['.human split on|off|<min chars>', 'Burst splitting for long replies'],
['.human think on|off', 'Thinking pause mid-typing'],
['.human chatlimit N', 'Per-chat outbound limit per minute'],
['.human warmup on|off', 'Warm-up ramp for new installs'],
['.human vip add|del|list <number>', 'VIP fast lane'],
['.human mark <text> | top | bottom | off | on', 'Watermark text and position'],
['.human mark frame none|box|pill|line|brackets', 'Watermark frame'],
['.human mark time on|off', 'Append HH:MM to the tag'],
['.human mark hidden on|off', 'Invisible per-install fingerprint'],
['.human mark sub <text>', 'Badge subtitle line'],
['.human mark preview', 'Preview the outgoing tag'],
['.human update', 'Check for signed core updates now'],
['.micro pause [minutes]', 'Snooze pacing (default 60, max 1440), auto-resumes'],
['.micro resume', 'Resume pacing immediately'],
['.micro chat <number> fast|natural|off|reset', 'Per-chat pacing override (off = no pacing or read receipts)'],
['.micro chat list', 'List per-chat overrides'],
['.micro doctor', 'Health check with warnings'],
['.micro status', 'Pause and override summary'],
['.micro mark theme classic|premium|luxury|neon|minimal|verified|bank', 'Apply a premium watermark theme'],
['.micro mark preview', 'Preview the premium watermark'],
];
$('.content', el).innerHTML =
'<p class="hint" style="margin-bottom:10px">Owner commands for Ladybug Mini / Baileys bots. Changes made here in Micro OS are written to the same settings file.</p>' +
'<table class="t"><thead><tr><th>Command</th><th>What it does</th></tr></thead><tbody>' +
cmds.map(([c, d]) => '<tr><td><code>' + esc(c) + '</code></td><td>' + esc(d) + '</td></tr>').join('') +
'</tbody></table>' +
'<h2 class="sec">Pacing API</h2>' +
'<pre class="code">POST /plan   Authorization: Bearer $MICRO_TOKEN\n{"text":"your reply","mode":"fast","elapsedMs":400}\n→ {"readDelayMs":312,"typingMs":611,"waitMs":211,"presence":"composing"}</pre>' +
'<h2 class="sec">Micro OS API</h2>' +
'<pre class="code">GET  /api/status        public overview + live stats\nGET  /api/doctor        health check + warnings\nGET  /api/settings      full settings (token)\nPOST /api/settings      patch settings (token)\nPOST /api/preset        apply preset (token)\nPOST /api/simulate      pacing simulation (token)\nPOST /api/mark-preview  watermark preview incl. premium (token)\nPOST /api/mark-theme    apply a premium watermark theme (token)\nPOST /api/pause         pause/resume pacing (token)\nPOST /api/chat-mode     per-chat override (token)\nGET  /api/export        settings backup (token)\nPOST /api/import        restore backup (token)\nGET  /api/audit?n=25    recent audit events (token)\nGET  /api/automations   timed rules (token)\nPOST /api/automations   add timed rule (token)\nGET  /api/webhooks      webhooks + deliveries (token)\nPOST /api/webhooks      add webhook (token)\nGET  /api/metrics       JSON metrics\nGET  /metrics           Prometheus metrics\nGET  /api/mcp           MCP servers + tools (token)\nPOST /api/mcp/connect   connect MCP server(s) (token)\nPOST /api/mcp/call      call an MCP tool (token)\nGET  /api/till/status   Ntando Till connection status\nPOST /api/till/alert    till alerts (X-Till-Secret)\nGET  /api/till/alerts   queued till alerts\nGET  /api/search?q=     universal local search\nGET  /api/search/suggest?q=  type-ahead suggestions\nGET  /api/websearch?q=  web search via DuckDuckGo\nPOST /api/search/docs   add a search doc (token)</pre>';
}
/* ---------- search ---------- */
const SEARCH_ICONS = { command:'⌨️', setting:'⚙️', preset:'🎛️', feature:'🧩', api:'🔌', audit:'📜', doc:'📝', web:'🌐' };
let searchTab = 'all';
let searchQuery = '';
function highlight(text, q) {
const safe = esc(text || '');
const terms = String(q || '').toLowerCase().split(/\s+/).filter(t => t.length >= 2);
if (!terms.length) return safe;
let out = safe;
for (const t of terms) {
const re = new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
out = out.replace(re, '<mark>$1</mark>');
}
return out;
}
function renderSearch(el) {
$('.content', el).innerHTML =
'<div class="searchbar"><input id="sInput" type="search" placeholder="Search commands, settings, features, API, docs, the web…" autocomplete="off" spellcheck="false"><button class="btn primary" id="sGo">Search</button></div>' +
'<div class="tabs" id="sTabs"></div>' +
'<div id="sOut"><div class="smeta">Type to search everything in Micro. Press <span class="kbd">Ctrl</span> + <span class="kbd">K</span> anywhere to jump here.</div><div class="chips" id="sQuick"></div></div>' +
'<div id="sDetail"></div>';
const tabs = [['all','All'],['command','Commands'],['setting','Settings'],['feature','Features'],['api','API'],['audit','Audit'],['doc','Docs'],['web','Web']];
const drawTabs = () => {
$('#sTabs', el).innerHTML = tabs.map(([id, label]) => '<button class="tab' + (searchTab === id ? ' active' : '') + '" data-tab="' + id + '">' + label + '</button>').join('');
$$('#sTabs .tab', el).forEach(b => b.addEventListener('click', () => { searchTab = b.dataset.tab; drawTabs(); runSearch(el); }));
};
drawTabs();
const quick = ['watermark','pause','quiet hours','preset','song','menu','web search','audio','backup'];
$('#sQuick', el).innerHTML = quick.map(q => '<button class="chipbtn" data-q="' + esc(q) + '">' + esc(q) + '</button>').join('');
$$('#sQuick .chipbtn', el).forEach(b => b.addEventListener('click', () => { $('#sInput', el).value = b.dataset.q; runSearch(el); }));
let timer = null;
const inp = $('#sInput', el);
inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => runSearch(el), 180); });
inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); runSearch(el); } });
$('#sGo', el).addEventListener('click', () => runSearch(el));
setTimeout(() => inp.focus(), 60);
runSearch(el);
}
async function runSearch(el) {
const out = $('#sOut', el); if (!out) return;
const q = ($('#sInput', el).value || '').trim();
searchQuery = q;
if (!q) {
out.innerHTML = '<div class="smeta">Type to search everything in Micro. Press <span class="kbd">Ctrl</span> + <span class="kbd">K</span> anywhere to jump here.</div><div class="chips">' +
['watermark','pause','quiet hours','preset','song','menu','web search','audio','backup'].map(x => '<button class="chipbtn" data-q="' + esc(x) + '">' + esc(x) + '</button>').join('') + '</div>';
$$('.chipbtn', out).forEach(b => b.addEventListener('click', () => { $('#sInput', el).value = b.dataset.q; runSearch(el); }));
return;
}
out.innerHTML = '<div class="smeta">Searching…</div>';
try {
if (searchTab === 'web') {
const r = await api('/api/websearch?q=' + encodeURIComponent(q) + '&limit=10');
if (r.error) { out.innerHTML = '<div class="msg err" style="display:block">Web search failed: ' + esc(r.error) + '</div>'; return; }
out.innerHTML = '<div class="smeta">Web results for “' + esc(q) + '” · ' + r.results.length + ' result(s) · ' + r.tookMs + ' ms · ' + esc(r.source || 'web') + '</div>' +
(r.results.length ? r.results.map((x, i) => webRow(x, q, i)).join('') : '<p class="hint">No web results.</p>');
bindWeb(out);
return;
}
const includeWeb = searchTab === 'all' && $('#sWeb', el) && $('#sWeb', el).checked;
const r = await api('/api/search?q=' + encodeURIComponent(q) + '&type=' + encodeURIComponent(searchTab) + '&limit=25' + (includeWeb ? '&web=1' : ''));
let html = '<div class="smeta">' + r.total + ' local result(s) for “' + esc(q) + '” · ' + r.tookMs + ' ms' +
(searchTab === 'all' ? ' <label style="margin-left:10px;cursor:pointer"><input type="checkbox" id="sWeb" ' + (includeWeb ? 'checked' : '') + ' style="accent-color:var(--amber);vertical-align:middle"> include web results</label>' : '') + '</div>';
if (!r.results.length) html += '<p class="hint">No local matches. Try the <b>Web</b> tab or check the spelling.</p>';
else html += r.results.map(x => localRow(x, q)).join('');
if (r.suggestions && r.suggestions.length) html += '<div class="smeta">Did you mean:</div><div class="chips">' + r.suggestions.map(s => '<button class="chipbtn" data-q="' + esc(s.text) + '">' + esc(s.text) + '</button>').join('') + '</div>';
if (r.web) {
html += '<h2 class="sec">Web results</h2>';
html += r.web.error ? '<div class="msg warn" style="display:block">Web search: ' + esc(r.web.error) + '</div>' : (r.web.results.length ? r.web.results.map((x, i) => webRow(x, q, i)).join('') : '<p class="hint">No web results.</p>');
}
if (searchTab === 'doc') html += '<div class="sdetail"><h3>Add a note or FAQ to the index</h3><div class="grid g2"><label class="f">Title<input id="docTitle" type="text" placeholder="Shipping policy"></label><label class="f">Link (optional)<input id="docUrl" type="url" placeholder="https://…"></label></div><label class="f" style="margin-top:8px">Text<textarea id="docText" rows="3" placeholder="We ship every weekday…"></textarea></label><div class="row" style="margin-top:8px"><button class="btn primary" id="docAdd">Add to search index</button></div></div>';
out.innerHTML = html;
$$('.chipbtn', out).forEach(b => b.addEventListener('click', () => { $('#sInput', el).value = b.dataset.q; runSearch(el); }));
$$('.sres[data-local]', out).forEach(row => row.addEventListener('click', () => showLocalDetail(el, r.results.find(x => x.id === row.dataset.local))));
bindWeb(out);
const sw = $('#sWeb', el); if (sw) sw.addEventListener('change', () => runSearch(el));
const addBtn = $('#docAdd', el);
if (addBtn) addBtn.addEventListener('click', async () => {
const title = $('#docTitle', el).value.trim();
if (!title) { toastIn(el, 'Title is required.', 'warn'); return; }
try {
await api('/api/search/docs', { method:'POST', body:{ title, text: $('#docText', el).value, url: $('#docUrl', el).value } });
toastIn(el, 'Added to the search index.', 'ok'); runSearch(el);
} catch (e) { toastIn(el, e.status === 401 ? 'Token required to add docs.' : e.message, 'err'); }
});
} catch (e) {
out.innerHTML = '<div class="msg err" style="display:block">' + esc(e.message) + '</div>';
}
}
function localRow(x, q) {
const icon = SEARCH_ICONS[x.type] || '🔎';
const meta = x.meta || {};
const extra = x.type === 'command' && meta.usage ? ' · ' + esc(meta.usage) : '';
return '<div class="sres" data-local="' + esc(x.id) + '"><div class="ico">' + icon + '</div><div class="main"><div class="ttl">' + highlight(x.title, q) + '<span class="badge">' + esc(x.type) + '</span></div><div class="snip">' + highlight(x.snippet, q) + '</div>' + (extra ? '<div class="url">' + extra + '</div>' : '') + '</div></div>';
}
function webRow(x, q, i) {
return '<div class="sres" data-web="' + i + '"><div class="ico">🌐</div><div class="main"><div class="ttl">' + highlight(x.title, q) + '</div><div class="snip">' + highlight(x.snippet, q) + '</div><div class="url">' + esc(x.url) + '</div></div></div>';
}
function bindWeb(out) {
$$('.sres[data-web]', out).forEach(row => row.addEventListener('click', () => {
const a = row.dataset.href;
const url = row.querySelector('.url') && row.querySelector('.url').textContent;
if (url) window.open(url, '_blank', 'noopener');
}));
}
function showLocalDetail(el, x) {
if (!x) return;
const box = $('#sDetail', el); if (!box) return;
const meta = x.meta || {};
let body = '<div class="sdetail"><h3>' + (SEARCH_ICONS[x.type] || '🔎') + ' ' + esc(x.title) + '</h3><p class="hint">' + esc(x.snippet) + '</p>';
if (x.type === 'command' || x.type === 'preset' || x.type === 'setting') {
const usage = meta.usage || (x.title.startsWith('.') ? x.title.split(' ')[0] : '');
if (meta.description) body += '<pre class="code">' + esc(meta.description) + '</pre>';
if (meta.usage) body += '<pre class="code">' + esc(meta.usage) + '</pre>';
body += '<div class="row">';
if (meta.usage || usage) body += '<button class="btn primary" id="sCopy">Copy command</button>';
if (x.type === 'setting' || x.type === 'preset') body += '<button class="btn" id="sOpenSetting">Open in Control Panel</button>';
if (x.route && x.route.startsWith('app:')) body += '<button class="btn" id="sOpenApp">Open ' + esc(x.route.slice(4)) + '</button>';
body += '</div>';
box.innerHTML = body + '</div>';
const copyBtn = $('#sCopy', box); if (copyBtn) copyBtn.addEventListener('click', async () => { try { await navigator.clipboard.writeText(meta.usage || usage); toastIn(el, 'Copied.', 'ok'); } catch(_) { toastIn(el, 'Copy failed.', 'warn'); } });
const osBtn = $('#sOpenSetting', box); if (osBtn) osBtn.addEventListener('click', () => { openApp('settings'); });
const oa = $('#sOpenApp', box); if (oa) oa.addEventListener('click', () => openApp(x.route.slice(4)));
} else if (x.type === 'api') {
body += '<pre class="code">' + esc(x.title) + '\n' + esc(meta.description || '') + '</pre><div class="row"><button class="btn" id="sOpenApp">Open Commands</button></div>';
box.innerHTML = body + '</div>';
const oa = $('#sOpenApp', box); if (oa) oa.addEventListener('click', () => openApp('commands'));
} else {
if (meta.url) body += '<div class="row"><button class="btn primary" id="sOpenUrl">Open link</button></div>';
if (x.route && x.route.startsWith('app:')) body += '<div class="row" style="margin-top:8px"><button class="btn" id="sOpenApp">Open ' + esc(x.route.slice(4)) + '</button></div>';
box.innerHTML = body + '</div>';
const ou = $('#sOpenUrl', box); if (ou) ou.addEventListener('click', () => window.open(meta.url, '_blank', 'noopener'));
const oa = $('#sOpenApp', box); if (oa) oa.addEventListener('click', () => openApp(x.route.slice(4)));
}
}
document.addEventListener('keydown', (e) => {
if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
e.preventDefault();
openApp('search');
setTimeout(() => { const w = openWins.get('search'); if (w) { const inp = $('#sInput', w.el); if (inp) { inp.focus(); inp.select(); } } }, 60);
}
});

/* ---------- start menu ---------- */
function openStart() { $('#startmenu').classList.add('open'); $('#tokenInput').value = TOKEN; settingsTokenNote(); }
function closeStart() { $('#startmenu').classList.remove('open'); }
$('#startbtn').addEventListener('click', (e) => { e.stopPropagation(); $('#startmenu').classList.contains('open') ? closeStart() : openStart(); });
$('#tokenSave').addEventListener('click', () => { saveToken($('#tokenInput').value); closeStart(); });
document.addEventListener('pointerdown', (e) => {
if (!e.target.closest('#startmenu') && !e.target.closest('#startbtn')) closeStart();
});
/* ---------- Ntando Till ---------- */
function renderTill(el) {
  $('.content', el).innerHTML =
    '<div class="grid g2" id="tillTiles"><div class="tile"><div class="k">Status</div><div class="v">…</div></div></div>' +
    '<h2 class="sec">What the bot can do</h2>' +
    '<pre class="code">.till                 today\'s sales summary\n.till stock           low stock / reorder list\n.till sales [date]    sales for a date\n.till turnover [day|week|month]\n.till pnl [period]    profit &amp; loss\n.till shift           open shifts / cash-up\n.till receipt &lt;ref&gt;  public receipt link\n.till link &lt;url&gt; &lt;api-key&gt;  owner only\n.till unlink          owner only</pre>' +
    '<h2 class="sec">Alerts</h2>' +
    '<p class="hint">The till can POST daily-summary, low-stock, large-sale and shift-closed alerts to <code>/api/till/alert</code> (X-Till-Secret). Micro queues them and emits the <code>till.alert</code> webhook event.</p>' +
    '<h2 class="sec">Connect</h2>' +
    '<div class="grid g2">' +
    '<label class="f">Till URL<input id="tillUrl" type="url" placeholder="https://til-pos-4zky.onrender.com"></label>' +
    '<label class="f">API key<input id="tillKey" type="password" placeholder="til_…" autocomplete="off"></label>' +
    '</div>' +
    '<div class="row" style="margin-top:10px"><button class="btn primary" id="tillSave">Connect</button><button class="btn" id="tillRemove">Unlink</button><button class="btn" id="tillRefresh">Refresh</button><span class="hint" id="tillState"></span></div>';
  $('#tillSave', el).addEventListener('click', async () => {
    try {
      const url = $('#tillUrl', el).value.trim(), apiKey = $('#tillKey', el).value.trim();
      if (!url || !apiKey) { $('#tillState', el).textContent = 'Enter URL and API key.'; return; }
      await api('/api/till/link', { method: 'POST', body: { url, apiKey } });
      $('#tillKey', el).value = ''; $('#tillState', el).textContent = 'Linked.'; refreshTillWin(el);
    } catch (e) { $('#tillState', el).textContent = e.status === 401 ? 'Token required.' : e.message; }
  });
  $('#tillRemove', el).addEventListener('click', async () => {
    try { await api('/api/till/unlink', { method: 'POST', body: {} }); $('#tillState', el).textContent = 'Unlinked.'; refreshTillWin(el); }
    catch (e) { $('#tillState', el).textContent = e.status === 401 ? 'Token required.' : e.message; }
  });
  $('#tillRefresh', el).addEventListener('click', () => refreshTillWin(el, true));
  refreshTillWin(el);
}
function refreshTillWin(el, force) {
  const box = $('#tillTiles', el); if (!box) return;
  api('/api/till/status' + (force ? '?force=1' : '')).then((d) => {
    box.innerHTML =
      tile('Status', d.configured ? (d.ok ? 'CONNECTED' : 'UNREACHABLE') : 'NOT CONFIGURED', d.configured ? d.url : 'link a till below') +
      tile('Till URL', d.url || '—', d.source ? 'source: ' + d.source : '') +
      tile('Last check', d.lastCheck ? new Date(d.lastCheck).toTimeString().slice(0, 8) : '—', d.ok ? 'health ok' : (d.error || 'not checked')) +
      tile('Delivery', 'Queued + webhook', 'till.alert event');
  }).catch((e) => { box.innerHTML = '<div class="msg err" style="display:block">' + esc(e.message) + '</div>'; });
}

/* ---------- boot ---------- */
buildIcons();
settingsTokenNote();
refreshStatus();
setTimeout(() => { const b = $('#boot'); if (b) { b.classList.add('gone'); setTimeout(() => b.remove(), 500); } }, 1150);
setTimeout(() => { openApp('status'); }, 1250);
})();
