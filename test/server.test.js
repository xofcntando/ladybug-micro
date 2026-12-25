const assert = require('assert');
const http = require('http');
const { handle } = require('../src/server');
const srv = http.createServer(handle).listen(0, async () => {
  const port = srv.address().port;
  const call = (method, path, body) => new Promise((ok) => {
    const r = http.request({ port, method, path, headers: { 'content-type': 'application/json' } }, (res) => {
      let d = ''; res.on('data', (c) => d += c); res.on('end', () => ok({ code: res.statusCode, body: d[0]==='{' ? JSON.parse(d) : d }));
    });
    r.end(body ? JSON.stringify(body) : undefined);
  });
  assert.strictEqual((await call('GET', '/healthz')).code, 200);
  const p = await call('POST', '/plan', { text: 'x'.repeat(3000), mode: 'fast', elapsedMs: 500 });
  assert.strictEqual(p.body.typingMs, 1200);
  assert.strictEqual(p.body.waitMs, 700);
  const man = await call('GET', '/updates/manifest.json');
  assert.strictEqual(man.code, 200); assert.ok(man.body.payload && man.body.sig, 'signed manifest is served');
  assert.strictEqual((await call('GET', '/updates/core.js')).code, 200);
  const fit = await call('POST', '/api/fit', { text: '\u2550'.repeat(40) + '\nhi', rule: 12 });
  assert.strictEqual(fit.code, 200);
  assert.strictEqual(fit.body.fitted.split('\n')[0].length, 12);
  assert.ok(fit.body.changed && fit.body.saved === 28);
  assert.strictEqual((await call('POST', '/api/fit', { text: 'plain' })).body.changed, false);
  assert.strictEqual((await call('GET', '/nope')).code, 404);
  for (const f of ['ntandomods-mark.png', 'ntandomods-lockup.png', 'favicon.png']) {
    const r = await new Promise((ok) => http.get({ port, path: '/' + f }, (res) => { const b = []; res.on('data', (c) => b.push(c)); res.on('end', () => ok(Buffer.concat(b))); }));
    assert.ok(r.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), f + ' is a real PNG (not base64 text)');
  }
  assert.strictEqual((await call('GET', '/../package.json')).code, 404);
  srv.close(); console.log('server: all tests passed');
});
