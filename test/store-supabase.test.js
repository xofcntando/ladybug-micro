const assert = require('assert');
const store = require('../src/store-supabase');

(async () => {
  // Without env vars the store is disabled and the file fallback is used.
  const oldUrl = process.env.SUPABASE_URL;
  const oldKey = process.env.SUPABASE_SECRET_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  assert.strictEqual(store.isConfigured(), false);

  process.env.SUPABASE_URL = 'https://example.supabase.co/';
  process.env.SUPABASE_SECRET_KEY = 'test-service-key';
  assert.strictEqual(store.isConfigured(), true);

  const calls = [];
  const origFetch = global.fetch;
  store._reset();
  global.fetch = async (url, opts) => {
    const u = String(url);
    const body = opts && opts.body ? JSON.parse(opts.body) : null;
    calls.push({ method: opts.method, url: u, headers: opts.headers, body });
    if (opts.method === 'GET') {
      if (u.includes('/micro_settings')) return { ok: true, status: 200, text: async () => JSON.stringify([{ key: 'default', data: { preset: 'business', watermark: 'AI' } }]) };
      if (u.includes('/micro_stats')) return { ok: true, status: 200, text: async () => JSON.stringify([{ key: 'default', data: { handled: 7, since: 123 } }]) };
      if (u.includes('/micro_guards')) return { ok: true, status: 200, text: async () => JSON.stringify([{ key: 'default', data: { seen: [['id1', 1]] } }]) };
      if (u.includes('/micro_logs')) return { ok: true, status: 200, text: async () => JSON.stringify([{ id: 1, at: '2026-01-01T00:00:00.000Z', type: 'handled', data: { c: 'abc' } }]) };
      if (u.includes('/micro_documents')) return { ok: true, status: 200, text: async () => JSON.stringify([{ collection: 'automations', id: 'default', data: [{ id: 'r1' }] }]) };
    }
    return { ok: true, status: 204, text: async () => '' };
  };

  try {
    assert.strictEqual(await store.init(), true);
    assert.strictEqual(store.getSettings().preset, 'business');
    assert.strictEqual(store.getStats().handled, 7);
    assert.deepStrictEqual(store.getGuards().seen, [['id1', 1]]);
    assert.strictEqual(store.recentLogs(5)[0].type, 'handled');
    assert.deepStrictEqual(store.getDoc('automations'), [{ id: 'r1' }]);

    // All calls use the service key headers and never hit a non-public table.
    assert.ok(calls.every((c) => c.url.startsWith('https://example.supabase.co/rest/v1/micro_')));
    assert.ok(calls.every((c) => c.headers.apikey === 'test-service-key' && c.headers.authorization === 'Bearer test-service-key'));

    // Writes update the cache immediately and are queued as PostgREST upserts/inserts.
    store.saveSettings({ preset: 'regulated' });
    store.saveStats({ handled: 8, ignored: 1 });
    store.saveGuards({ seen: [] });
    store.appendLog({ t: '2026-01-02T00:00:00.000Z', type: 'config', keys: ['mode'] });
    store.saveDoc('webhooks', [{ id: 'w1' }]);
    await store.flush();

    assert.strictEqual(store.getSettings().preset, 'regulated');
    assert.strictEqual(store.getStats().handled, 8);
    assert.strictEqual(store.getStats().ignored, undefined);
    assert.strictEqual(store.getDoc('webhooks')[0].id, 'w1');
    assert.ok(store.recentLogs(5).some((e) => e.type === 'config'));

    const writes = calls.filter((c) => c.method === 'POST');
    assert.ok(writes.some((c) => c.url.includes('/micro_settings?on_conflict=key') && c.headers.prefer.includes('resolution=merge-duplicates')));
    assert.ok(writes.some((c) => c.url.includes('/micro_stats?on_conflict=key')));
    assert.ok(writes.some((c) => c.url.includes('/micro_guards?on_conflict=key')));
    assert.ok(writes.some((c) => c.url.endsWith('/micro_logs') && c.body[0].type === 'config'));
    assert.ok(writes.some((c) => c.url.includes('/micro_documents?on_conflict=collection%2Cid') && c.body[0].collection === 'webhooks'));
  } finally {
    global.fetch = origFetch;
    store._reset();
    if (oldUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.SUPABASE_SECRET_KEY; else process.env.SUPABASE_SECRET_KEY = oldKey;
  }

  console.log('store-supabase: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
