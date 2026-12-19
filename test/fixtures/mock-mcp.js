// Minimal stdio MCP server used by test/mcp.test.js
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
const TOOLS = [
  { name: 'echo', description: 'Echo back the text', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } },
  { name: 'add', description: 'Add two numbers', inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } } } },
];
rl.on('line', (line) => {
  let msg; try { msg = JSON.parse(line); } catch (_) { return; }
  if (msg.id === undefined) return; // notification
  const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
  if (msg.method === 'initialize') return reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'mock-mcp', version: '1.0.0' } });
  if (msg.method === 'tools/list') return reply({ tools: TOOLS });
  if (msg.method === 'tools/call') {
    const { name, arguments: a = {} } = msg.params || {};
    if (name === 'echo') return reply({ content: [{ type: 'text', text: String(a.text || '') }] });
    if (name === 'add') return reply({ content: [{ type: 'text', text: String((Number(a.a) || 0) + (Number(a.b) || 0)) }] });
    return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'unknown tool ' + name } }) + '\n');
  }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'method not found' } }) + '\n');
});
