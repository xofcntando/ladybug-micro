process.env.MICRO_DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/mcp-');
const assert = require('assert');
const path = require('path');
const mcp = require('../src/mcp');

(async () => {
  // config defaults: no key -> no servers
  const savedKey = process.env.RAPIDAPI_API_KEY;
  delete process.env.RAPIDAPI_API_KEY;
  delete process.env.MICRO_MCP_CONFIG;
  assert.deepStrictEqual(mcp.servers(), []);
  process.env.RAPIDAPI_API_KEY = 'test-key-123';
  const def = mcp.servers();
  assert.strictEqual(def.length, 1);
  assert.ok(def[0].name.includes('RapidAPI'));
  assert.ok(def[0].args.join(' ').includes('mcp-remote'));
  assert.ok(!def[0].args.join(' ').includes('test-key-123'), 'api key masked in listing');
  delete process.env.RAPIDAPI_API_KEY;

  // save a mock server config and connect
  const mock = path.join(__dirname, 'fixtures', 'mock-mcp.js');
  mcp.saveConfig({ mcpServers: { mock: { command: process.execPath, args: [mock] } } });
  const s = mcp.servers();
  assert.strictEqual(s.length, 1);
  assert.strictEqual(s[0].name, 'mock');
  assert.strictEqual(s[0].status, 'idle');

  const conn = await mcp.connect('mock');
  assert.strictEqual(conn.status, 'ready');
  assert.strictEqual(conn.tools.length, 2);
  assert.ok(conn.tools.some((t) => t.name === 'echo'));

  const list = mcp.servers();
  assert.strictEqual(list[0].status, 'ready');
  assert.strictEqual(list[0].tools.length, 2);

  const echo = await mcp.call('mock', 'echo', { text: 'hello mcp' });
  assert.strictEqual(echo.content[0].text, 'hello mcp');
  const sum = await mcp.call('mock', 'add', { a: 2, b: 40 });
  assert.strictEqual(sum.content[0].text, '42');

  await assert.rejects(() => mcp.call('mock', 'nope', {}), /unknown tool/);
  await assert.rejects(() => mcp.call('missing', 'x', {}), /unknown MCP server/);

  assert.strictEqual(mcp.disconnect('mock'), true);
  assert.strictEqual(mcp.disconnect('mock'), false);
  assert.strictEqual(mcp.servers()[0].status, 'idle');
  console.log('mcp: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
