/**
 * Ladybug Micro MCP client (v2.2) - connect Model Context Protocol servers.
 *
 * Servers are configured as JSON in the familiar shape:
 *   { "mcpServers": { "name": { "command": "npx", "args": ["mcp-remote", "https://...", "--header", "x-api-key: ..."] } } }
 *
 * Where the config comes from (first found wins):
 *   1. process.env.MICRO_MCP_CONFIG - inline JSON or a path to a JSON file
 *   2. data/mcp.json (kept out of git)
 *   3. RAPIDAPI_API_KEY env var -> built-in RapidAPI Hub web access server via mcp-remote
 *
 * The client spawns each server, speaks JSON-RPC 2.0 over stdio (newline-delimited),
 * runs initialize / notifications/initialized / tools/list / tools/call, and keeps
 * a small status + tool cache. Zero npm dependencies.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const store = require('./store-supabase');

const DATA_DIR = process.env.MICRO_DATA_DIR || path.join(__dirname, '..', 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'mcp.json');
const PROTOCOL = '2024-11-05';

let defaultServers = null;
function defaultConfig() {
  const key = process.env.RAPIDAPI_API_KEY || '';
  if (!key) return { mcpServers: {} };
  return {
    mcpServers: {
      'RapidAPI Hub - API Web Access Management': {
        command: 'npx',
        args: ['mcp-remote', 'https://mcp.rapidapi.com',
          '--header', 'x-api-host: api-web-access-management.p.rapidapi.com',
          '--header', `x-api-key: ${key}`],
      },
    },
  };
}

function loadConfig() {
  const env = process.env.MICRO_MCP_CONFIG;
  if (env) {
    try {
      if (env.trim().startsWith('{')) return JSON.parse(env);
      return JSON.parse(fs.readFileSync(env, 'utf8'));
    } catch (_) { /* fall through */ }
  }
  if (store.isConfigured()) {
    const doc = store.getDoc('mcp');
    if (doc && doc.mcpServers) return doc;
    return defaultConfig();
  }
  try {
    const file = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (file && file.mcpServers) return file;
  } catch (_) { /* no file */ }
  return defaultConfig();
}

function maskArgs(args) {
  const out = [];
  for (let i = 0; i < (args || []).length; i++) {
    const a = String(args[i]);
    if (/^(x-api-key|authorization|--header)$/i.test(a) || /key|token|secret/i.test(a)) {
      out.push(a.replace(/([:=]\s*)\S+/, '$1••••'));
    } else out.push(a);
  }
  return out;
}

/* ------------------------------ stdio JSON-RPC ------------------------------ */

class StdioClient {
  constructor(name, spec) {
    this.name = name;
    this.spec = spec;
    this.child = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buf = '';
    this.status = 'idle';
    this.error = null;
    this.tools = [];
    this.ready = null;
  }

  start(timeoutMs = 20000) {
    if (this.ready) return this.ready;
    this.status = 'starting';
    this.ready = new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, v) => { if (!settled) { settled = true; clearTimeout(timer); fn(v); } };
      const timer = setTimeout(() => {
        this.status = 'timeout';
        this.error = `initialize timed out after ${timeoutMs} ms`;
        try { if (this.child) this.child.kill(); } catch (_) {}
        done(reject, new Error(this.error));
      }, timeoutMs);
      let child;
      try {
        child = spawn(this.spec.command, this.spec.args || [], {
          stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env, ...(this.spec.env || {}) },
          cwd: this.spec.cwd || undefined,
        });
      } catch (e) {
        this.status = 'error';
        this.error = e.message;
        return done(reject, e);
      }
      this.child = child;
      child.on('error', (e) => {
        this.status = 'error';
        this.error = e.message;
        done(reject, e);
        this._failAll(e);
      });
      child.on('exit', (code) => {
        if (this.status !== 'ready') { this.status = 'exited'; this.error = 'exited with code ' + code; done(reject, new Error(this.error)); }
        else { this.status = 'exited'; this.error = 'server exited with code ' + code; }
        this._failAll(new Error('MCP server exited'));
        this.ready = null;
      });
      child.stderr.on('data', (d) => { /* mcp-remote logs here; keep last line for errors */ this.lastStderr = String(d).slice(-400); });
      child.stdout.on('data', (d) => this._onData(d));
      this.request('initialize', {
        protocolVersion: PROTOCOL,
        capabilities: {},
        clientInfo: { name: 'ladybug-micro', version: '2.2.0' },
      }, timeoutMs).then((res) => {
        this.notify('notifications/initialized', {});
        this.status = 'ready';
        this.error = null;
        return this.request('tools/list', {}, timeoutMs).then((list) => {
          this.tools = Array.isArray(list && list.tools) ? list.tools : [];
          done(resolve, this);
        }).catch(() => done(resolve, this));
      }).catch((e) => {
        this.status = 'error';
        this.error = e.message;
        done(reject, e);
      });
    });
    this.ready.catch(() => {});
    return this.ready;
  }

  _onData(chunk) {
    this.buf += chunk.toString('utf8');
    let idx;
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, idx).trim();
      this.buf = this.buf.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch (_) { continue; }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        clearTimeout(timer);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'MCP error'));
        else resolve(msg.result);
      }
    }
  }

  _failAll(err) {
    for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(err); }
    this.pending.clear();
  }

  _write(obj) {
    if (!this.child || !this.child.stdin || this.child.killed) throw new Error('MCP server is not running');
    this.child.stdin.write(JSON.stringify(obj) + '\n');
  }

  notify(method, params) {
    try { this._write({ jsonrpc: '2.0', method, params: params || {} }); } catch (_) {}
  }

  request(method, params = {}, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this._write({ jsonrpc: '2.0', id, method, params }); }
      catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e); }
    });
  }

  async callTool(name, args = {}, timeoutMs = 30000) {
    await this.start();
    const res = await this.request('tools/call', { name, arguments: args || {} }, timeoutMs);
    return res;
  }

  stop() {
    this.ready = null;
    this.status = 'idle';
    this.tools = [];
    try { if (this.child) this.child.kill(); } catch (_) {}
    this.child = null;
  }
}

/* ------------------------------ manager ------------------------------ */

const clients = new Map(); // name -> StdioClient

function servers() {
  const cfg = loadConfig();
  const map = cfg && cfg.mcpServers && typeof cfg.mcpServers === 'object' ? cfg.mcpServers : {};
  return Object.entries(map).map(([name, spec]) => {
    const c = clients.get(name);
    return {
      name,
      command: spec.command,
      args: maskArgs(spec.args || []),
      status: c ? c.status : 'idle',
      error: c ? c.error : null,
      tools: c ? c.tools.map((t) => ({ name: t.name, description: t.description || '' })) : [],
    };
  });
}

function client(name) {
  const cfg = loadConfig();
  const map = cfg && cfg.mcpServers && typeof cfg.mcpServers === 'object' ? cfg.mcpServers : {};
  const spec = map[name];
  if (!spec) throw new Error('unknown MCP server: ' + name);
  if (!spec.command) throw new Error('MCP server has no command');
  let c = clients.get(name);
  if (!c) { c = new StdioClient(name, spec); clients.set(name, c); }
  return c;
}

async function connect(name, opts = {}) {
  const c = client(name);
  await c.start(opts.timeoutMs || 20000);
  return { name, status: c.status, tools: c.tools.map((t) => ({ name: t.name, description: t.description || '' })) };
}

async function connectAll(opts = {}) {
  const out = [];
  for (const s of servers()) {
    try { out.push(await connect(s.name, opts)); }
    catch (e) { out.push({ name: s.name, status: 'error', error: e.message, tools: [] }); }
  }
  return out;
}

async function tools(name) {
  const c = client(name);
  await c.start();
  return c.tools;
}

async function call(name, tool, args = {}, opts = {}) {
  if (!tool) throw new Error('tool name is required');
  const c = client(name);
  await c.start();
  const res = await c.callTool(tool, args || {}, opts.timeoutMs || 30000);
  return res;
}

function disconnect(name) {
  const c = clients.get(name);
  if (c) { c.stop(); clients.delete(name); return true; }
  return false;
}
function disconnectAll() {
  for (const c of clients.values()) c.stop();
  clients.clear();
}

/** Write a config (used by tests / setup). The file is kept in data/ (not in git). */
function saveConfig(cfg) {
  if (store.isConfigured()) { store.saveDoc('mcp', cfg); return 'supabase:micro_documents/mcp'; }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
  return CONFIG_FILE;
}

module.exports = { PROTOCOL, loadConfig, saveConfig, servers, connect, connectAll, tools, call, disconnect, disconnectAll, maskArgs, StdioClient, CONFIG_FILE };
