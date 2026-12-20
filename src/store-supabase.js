/**
 * Ladybug Micro Supabase store (PostgREST over plain fetch, zero npm deps).
 *
 * Used by the deployed service when SUPABASE_URL and SUPABASE_SECRET_KEY are set.
 * The service key is a server-side secret and bypasses RLS; never expose it to bots
 * or browsers. Tables live in the public schema with a micro_ prefix:
 *   micro_settings, micro_stats, micro_guards, micro_logs, micro_documents.
 *
 * Reads are served from an in-memory cache hydrated once at service startup.
 * Writes update the cache immediately and are queued to PostgREST so the existing
 * synchronous module APIs keep working unchanged.
 */

const SETTINGS_KEY = 'default';
const STATS_KEY = 'default';
const GUARDS_KEY = 'default';
const LOG_CACHE_MAX = 200;
const STATS_FIELDS = ['handled', 'duplicates', 'limited', 'typed', 'typedMs', 'savedMs', 'reads', 'bursts', 'since'];

const state = {
  settings: null,
  stats: null,
  guards: null,
  logs: [],
  docs: new Map(),
  hydrated: false,
};
let queue = Promise.resolve();

function config() {
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = String(process.env.SUPABASE_SECRET_KEY || '').trim();
  return { url, key };
}

function isConfigured() {
  const c = config();
  return !!(c.url && c.key);
}

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

async function request(method, path, { body, headers = {}, timeoutMs = 10000 } = {}) {
  const { url, key } = config();
  if (!url || !key) throw new Error('Supabase is not configured');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url + path, {
      method,
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = '';
      try { detail = await res.text(); } catch (_) { /* ignore */ }
      throw new Error(`Supabase ${method} ${path} -> HTTP ${res.status}${detail ? ': ' + detail.slice(0, 300) : ''}`);
    }
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  } finally {
    clearTimeout(timer);
  }
}

function enqueue(task) {
  queue = queue.then(task).catch((e) => {
    console.error('[store-supabase] write failed:', e.message);
  });
  return queue;
}

async function upsert(table, row, onConflict) {
  const q = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
  await request('POST', `/rest/v1/${table}${q}`, {
    body: [row],
    headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
  });
}

async function insertLog(row) {
  await request('POST', '/rest/v1/micro_logs', {
    body: [row],
    headers: { prefer: 'return=minimal' },
  });
}

/** Load all persistent state into the cache. Safe to call once at service startup. */
async function init() {
  if (!isConfigured()) return false;
  try {
    const [settings, stats, guards, logs, docs] = await Promise.all([
      request('GET', `/rest/v1/micro_settings?key=eq.${encodeURIComponent(SETTINGS_KEY)}&select=key,data,updated_at`),
      request('GET', `/rest/v1/micro_stats?key=eq.${encodeURIComponent(STATS_KEY)}&select=key,data,updated_at`),
      request('GET', `/rest/v1/micro_guards?key=eq.${encodeURIComponent(GUARDS_KEY)}&select=key,data,updated_at`),
      request('GET', '/rest/v1/micro_logs?select=id,at,type,data&order=at.desc&limit=' + LOG_CACHE_MAX),
      request('GET', '/rest/v1/micro_documents?select=collection,id,data,updated_at'),
    ]);
    state.settings = Array.isArray(settings) && settings[0] ? settings[0].data || null : null;
    state.stats = Array.isArray(stats) && stats[0] ? stats[0].data || null : null;
    state.guards = Array.isArray(guards) && guards[0] ? guards[0].data || null : null;
    state.logs = Array.isArray(logs)
      ? logs.slice().reverse().map((row) => ({ t: row.at, type: row.type, ...(row.data || {}) }))
      : [];
    state.docs = new Map();
    if (Array.isArray(docs)) {
      for (const row of docs) if (row && row.collection) state.docs.set(row.collection, row.data);
    }
    state.hydrated = true;
    return true;
  } catch (e) {
    console.error('[store-supabase] init failed:', e.message);
    return false;
  }
}

/* ------------------------------ settings ------------------------------ */

function getSettings() {
  return clone(state.settings) || {};
}

function saveSettings(data) {
  state.settings = clone(data) || {};
  enqueue(() => upsert('micro_settings', {
    key: SETTINGS_KEY,
    data: state.settings,
    updated_at: new Date().toISOString(),
  }, 'key'));
  return true;
}

/* ------------------------------- stats -------------------------------- */

function cleanStats(data) {
  const out = {};
  for (const k of STATS_FIELDS) if (data && data[k] != null) out[k] = data[k];
  return out;
}

function getStats() {
  return clone(state.stats) || {};
}

function saveStats(data) {
  const next = cleanStats(data);
  if (Object.keys(next).length === 0) return true;
  state.stats = next;
  enqueue(() => upsert('micro_stats', {
    key: STATS_KEY,
    data: next,
    updated_at: new Date().toISOString(),
  }, 'key'));
  return true;
}

/* ------------------------------- guards ------------------------------- */

function getGuards() {
  return clone(state.guards) || {};
}

function saveGuards(data) {
  state.guards = clone(data) || {};
  enqueue(() => upsert('micro_guards', {
    key: GUARDS_KEY,
    data: state.guards,
    updated_at: new Date().toISOString(),
  }, 'key'));
  return true;
}

/* -------------------------------- logs -------------------------------- */

function appendLog(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const { t, type, ...rest } = entry;
  const at = t || new Date().toISOString();
  const row = { at, type: String(type || 'event'), data: rest };
  state.logs.push({ t: at, type: row.type, ...rest });
  if (state.logs.length > LOG_CACHE_MAX) state.logs.shift();
  enqueue(() => insertLog(row));
  return true;
}

function recentLogs(n = 25) {
  const max = Math.max(1, Math.min(LOG_CACHE_MAX, Number(n) || 25));
  return clone(state.logs.slice(-max));
}

/* ----------------------------- documents ------------------------------ */

function getDoc(collection) {
  return state.docs.has(collection) ? clone(state.docs.get(collection)) : null;
}

function saveDoc(collection, data) {
  const value = clone(data);
  state.docs.set(collection, value);
  enqueue(() => upsert('micro_documents', {
    collection,
    id: 'default',
    data: value,
    updated_at: new Date().toISOString(),
  }, 'collection,id'));
  return true;
}

/** Wait for all queued writes to finish (used by tests and graceful shutdown). */
function flush() {
  return queue;
}

/** Adapter injected into humanize.js by the service entrypoint. */
function humanizeAdapter() {
  return {
    getSettings,
    saveSettings,
    getStats,
    saveStats,
    getGuards,
    saveGuards,
    appendLog,
    recentLogs,
  };
}

function _reset() {
  state.settings = null;
  state.stats = null;
  state.guards = null;
  state.logs = [];
  state.docs = new Map();
  state.hydrated = false;
  queue = Promise.resolve();
}

module.exports = {
  isConfigured,
  init,
  getSettings,
  saveSettings,
  getStats,
  saveStats,
  getGuards,
  saveGuards,
  appendLog,
  recentLogs,
  getDoc,
  saveDoc,
  flush,
  humanizeAdapter,
  _reset,
};
