#!/usr/bin/env node
// One-shot MCP client for Hostinger: starts the pinned official server, performs ONE request, exits.
// Nothing stays resident. Auth = the OAuth credentials the server already stores in %APPDATA%\hostinger-mcp.
//
//   node hx.mjs [--server all|hosting|wordpress|dns|domains|billing|mail|vps|reach|ecommerce|agency-hosting|wp-sites] tools
//   node hx.mjs [--server ...] call <tool> <json | @file.json | ->      (- = read JSON from stdin)
//
// Output: the tool result text on stdout; errors on stderr with exit code 1.
import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = path.join(here, '..', 'vendor', 'node_modules', '@hostinger', 'mcp', 'src', 'servers');
const SERVERS = new Set(['all', 'hosting', 'wordpress', 'dns', 'domains', 'billing', 'mail', 'vps', 'reach', 'ecommerce', 'agency-hosting', 'gpu']);

const argv = process.argv.slice(2);
let server = 'all';
if (argv[0] === '--server') { server = argv[1]; argv.splice(0, 2); }
const [cmd, tool, rawArgs] = argv;

function fail(msg) { process.stderr.write(`hx: ${msg}\n`); process.exit(1); }

let entry;
if (server === 'wp-sites') entry = path.join(os.homedir(), '.hostinger-mcp', 'wordpress-sites.js');
else if (SERVERS.has(server)) entry = path.join(pkg, `${server}.js`);
else fail(`servidor desconocido '${server}'`);
if (!existsSync(entry)) fail(`no existe ${entry}`);
if (cmd !== 'tools' && cmd !== 'call') fail('uso: hx.mjs [--server X] tools | call <tool> <json|@file|->');
if (cmd === 'call' && !/^[\w.-]{1,80}$/.test(tool || '')) fail('nombre de herramienta no válido');

let args = {};
if (cmd === 'call') {
  let txt = rawArgs ?? '{}';
  if (txt === '-') txt = readFileSync(0, 'utf8');
  else if (txt.startsWith('@')) txt = readFileSync(txt.slice(1), 'utf8');
  txt = txt.replace(/^﻿/, '');   // PowerShell pipes/files often add a UTF-8 BOM
  try { args = JSON.parse(txt); } catch (e) { fail(`JSON de argumentos no válido: ${e.message}`); }
}

const child = spawn(process.execPath, [entry], {
  stdio: ['pipe', 'pipe', 'inherit'],
  env: { ...process.env, USER_AGENT: 'extension;claude-code;skill-hx;1.0' },
});
// Generous limit: OAuth login (browser) or long deploy uploads may take a while.
const timer = setTimeout(() => { child.kill(); fail('tiempo de espera agotado (10 min)'); }, 600_000);

let buf = '', nextId = 1;
const pending = new Map();
child.stdout.on('data', (d) => {
  buf += d.toString('utf8');
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }      // ignore non-protocol output
    if (msg.id != null && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  }
});
child.on('exit', (code) => { if (pending.size) fail(`el servidor terminó (código ${code}) antes de responder`); });

function rpc(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  return new Promise((resolve) => pending.set(id, resolve));
}

try {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'hx', version: '1.0' } });
  if (init.error) fail(`initialize: ${init.error.message}`);
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  if (cmd === 'tools') {
    const r = await rpc('tools/list', {});
    if (r.error) fail(r.error.message);
    for (const t of r.result.tools) console.log(`${t.name}\t${(t.description || '').split('\n')[0].slice(0, 160)}`);
  } else {
    const r = await rpc('tools/call', { name: tool, arguments: args });
    if (r.error) fail(r.error.message);
    for (const c of r.result.content || []) console.log(c.type === 'text' ? c.text : JSON.stringify(c));
    if (r.result.isError) { clearTimeout(timer); child.kill(); process.exit(1); }
  }
} finally {
  clearTimeout(timer);
  child.stdin.end(); child.kill();
}
