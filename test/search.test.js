process.env.MICRO_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/search-');
const assert = require('assert');
const s = require('../src/search');

(async () => {
  // tokenizer: stop words dropped, CJK split
  assert.deepStrictEqual(s.tokenize('How do I set the watermark?'), ['set', 'watermark']);
  assert.ok(s.tokenize('发送语音').length >= 3);
  assert.strictEqual(s.levenshtein('watermarl', 'watermark', 1), 1);

  // BM25 search finds the right docs and ranks titles high
  const r = s.search('watermark');
  assert.ok(r.total > 3);
  assert.ok(/watermark/i.test(r.results[0].title));
  assert.ok(r.results.some((x) => x.type === 'feature' && /Watermark Studio/.test(x.title)));
  assert.ok(r.results.some((x) => x.type === 'setting' && /watermark/.test(x.title)));
  assert.ok(r.tookMs >= 0);

  // command search from the bot catalog
  const c = s.search('song');
  assert.ok(c.results.some((x) => x.type === 'command' && x.title.includes('.song')));

  // typo tolerance
  const typo = s.search('watermarl');
  assert.ok(typo.results.some((x) => /watermark/i.test(x.title)), 'fuzzy match');

  // prefix and suggestions
  const sug = s.suggest('water');
  assert.ok(sug.some((x) => /watermark/i.test(x.text)));
  assert.ok(s.suggest('set').length > 0);

  // type filter
  const onlyApi = s.search('api', { type: 'api' });
  assert.ok(onlyApi.results.every((x) => x.type === 'api'));

  // audit events are searchable
  const aud = s.search('preset', { audit: [{ t: new Date().toISOString(), type: 'preset', from: 'advanced', to: 'business' }] });
  assert.ok(aud.results.some((x) => x.type === 'audit'));

  // custom docs: add, search, remove
  const add = s.addDoc({ title: 'Shipping policy', text: 'We ship every weekday by courier', tags: ['faq'] });
  assert.ok(add.ok);
  assert.ok(s.search('courier').results.some((x) => x.title === 'Shipping policy'));
  assert.ok(s.stats().customDocs === 1);
  assert.ok(s.removeDoc(add.doc.id).ok);
  assert.ok(!s.search('courier').results.some((x) => x.title === 'Shipping policy'));
  assert.strictEqual(s.addDoc({}).ok, false);

  // DuckDuckGo HTML parsing
  const html = '<div class="result__body"><a class="result__a" href="https://example.com/a">Example &amp; Co</a><a class="result__snippet">A <b>great</b> result</a></div>' +
    '<div class="result__body"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Ffoo.test%2Fb">Foo</a><div class="result__snippet">Second</div></div>';
  const parsed = s.parseDuckDuckGo(html);
  assert.strictEqual(parsed.length, 2);
  assert.strictEqual(parsed[0].url, 'https://example.com/a');
  assert.strictEqual(parsed[0].title, 'Example & Co');
  assert.ok(/great result/.test(parsed[0].snippet));
  assert.strictEqual(parsed[1].url, 'https://foo.test/b');
  assert.strictEqual(parsed[1].host, 'foo.test');

  // Bing RSS parsing
  const rss = '<rss><channel><item><title>OpenAI &amp; Co</title><link>https://openai.com/</link><description>Research lab</description></item></channel></rss>';
  const b = s.parseBingRss(rss);
  assert.strictEqual(b.length, 1);
  assert.strictEqual(b[0].title, 'OpenAI & Co');
  assert.strictEqual(b[0].host, 'openai.com');

  // webSearch: Bing first, DuckDuckGo fallback, graceful failure
  const orig = global.fetch;
  global.fetch = async (u) => String(u).includes('bing.com')
    ? { ok: true, text: async () => rss }
    : { ok: true, text: async () => html };
  const w = await s.webSearch('test');
  assert.strictEqual(w.source, 'bing'); assert.strictEqual(w.results.length, 1);
  global.fetch = async (u) => String(u).includes('bing.com')
    ? { ok: true, text: async () => '<rss></rss>' }
    : { ok: true, text: async () => html };
  const w2 = await s.webSearch('test');
  assert.strictEqual(w2.source, 'duckduckgo'); assert.strictEqual(w2.results.length, 2);
  global.fetch = async () => { throw new Error('offline'); };
  const w3 = await s.webSearch('test');
  assert.ok(w3.error && w3.results.length === 0);
  global.fetch = orig;

  console.log('search: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
