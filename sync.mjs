#!/usr/bin/env node
// claude-config: sincroniza la configuración global de Claude Code con este repo.
//
//   node sync.mjs export            ~/.claude  -> repo (saneado + escaneo de secretos)
//   node sync.mjs install [--dry-run]  repo -> ~/.claude (con copia de seguridad)
//   node sync.mjs push ["mensaje"]  export + commit + push
//   node sync.mjs pull [--dry-run]  git pull + install
//
// Solo usa Node (>=18) y git: funciona igual en Windows, macOS y Linux.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.dirname(fileURLToPath(import.meta.url));
const MIRROR = path.join(REPO, 'claude');
const EXTERNAL_FILE = path.join(REPO, 'external-skills.json');
const ALLOWLIST_FILE = path.join(REPO, 'secret-allowlist.txt');
const HOME = os.homedir();
const CLAUDE_HOME = process.env.CLAUDE_CONFIG_DIR
  ? path.resolve(process.env.CLAUDE_CONFIG_DIR.replace(/^~(?=$|[\\/])/, HOME))
  : path.join(HOME, '.claude');

// Qué se sincroniza (relativo a ~/.claude). Lo que no existe se ignora.
const FILES = ['CLAUDE.md', 'RTK.md', 'settings.json', 'mcp-hostinger.json', 'keybindings.json',
  'statusline.sh', 'statusline.ps1'];
const DIRS = ['agents', 'hooks', 'skills', 'commands', 'output-styles'];
// Nunca se copian, estén donde estén.
const SKIP_NAMES = new Set(['.git', '.trash', 'node_modules', '.DS_Store', 'Thumbs.db', '__pycache__', '.env',
  '.credentials.json', 'credentials.json']);
const SKIP_EXT = new Set(['.pem', '.key', '.p12', '.pfx', '.keystore', '.jks']);
// Skills gestionadas por claude.ai (se sincronizan solas en cada máquina).
const SKIP_SKILLS = new Set(['synced']);
// Claves de settings.json propias de una cuenta/máquina.
const DROP_SETTINGS = [['remote', 'defaultEnvironmentId']];

const SECRET_PATTERNS = [
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}/],
  ['GitHub PAT', /\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ['Anthropic key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI key', /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abpr]-[A-Za-z0-9-]{10,}/],
  ['Private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----\s*\n[A-Za-z0-9+/=]{40,}/],
  ['Credential JSON', /"(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password)"\s*:\s*"[^"{}<>$\s]{16,}"/i],
];

const args = process.argv.slice(2);
const cmd = args[0];
const DRY = args.includes('--dry-run');
const log = (...a) => console.log(...a);
const die = (msg) => { console.error(`\n✖ ${msg}`); process.exit(1); };

// ---------- utilidades ----------
function run(bin, argv, opts = {}) {
  const r = spawnSync(bin, argv, { cwd: REPO, encoding: 'utf8', ...opts });
  if (r.error) throw r.error;
  return r;
}
function git(argv, opts = {}) {
  const r = run('git', argv, { stdio: 'inherit', ...opts });
  if (r.status !== 0 && !opts.allowFail) die(`git ${argv.join(' ')} falló (código ${r.status})`);
  return r;
}
function gitOut(cwd, argv) {
  const r = run('git', ['-C', cwd, ...argv]);
  return r.status === 0 ? r.stdout.trim() : null;
}
const fwd = (p) => p.replace(/\\/g, '/');
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function skipEntry(name) {
  return SKIP_NAMES.has(name) || SKIP_EXT.has(path.extname(name).toLowerCase());
}

function copyTree(src, dst, onFile) {
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (skipEntry(ent.name)) continue;
    const s = path.join(src, ent.name), d = path.join(dst, ent.name);
    if (ent.isSymbolicLink()) { log(`  · enlace omitido: ${s}`); continue; }
    if (ent.isDirectory()) copyTree(s, d, onFile);
    else if (ent.isFile()) onFile(s, d);
  }
}

function walkStrings(v, fn) {
  if (typeof v === 'string') return fn(v);
  if (Array.isArray(v)) return v.map((x) => walkStrings(x, fn));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = walkStrings(x, fn);
    return o;
  }
  return v;
}

// Rutas absolutas de esta máquina -> marcadores portables.
function toTemplate(s) {
  const nodeRe = /"?[A-Za-z]:[\\/]Program Files[\\/]nodejs[\\/]node(?:\.exe)?"?/gi;
  let out = s.replace(nodeRe, 'node');
  const low = fwd(out).toLowerCase();
  if (low.includes(fwd(HOME).toLowerCase())) {
    out = fwd(out)
      .replace(new RegExp(escRe(fwd(CLAUDE_HOME)), 'gi'), '{{CLAUDE_HOME}}')
      .replace(new RegExp(escRe(fwd(HOME)), 'gi'), '{{HOME}}');
  }
  return out;
}
const fromTemplate = (s) => s.replaceAll('{{CLAUDE_HOME}}', fwd(CLAUDE_HOME)).replaceAll('{{HOME}}', fwd(HOME));

function sanitizeJson(rel, text) {
  let j;
  try { j = JSON.parse(text.replace(/^﻿/, '')); } catch { die(`${rel} no es JSON válido`); }
  if (rel === 'settings.json') {
    for (const keyPath of DROP_SETTINGS) {
      let o = j;
      for (const k of keyPath.slice(0, -1)) o = o?.[k];
      if (o && typeof o === 'object') delete o[keyPath.at(-1)];
      const parent = keyPath.slice(0, -1).reduce((a, k) => a?.[k], j);
      if (keyPath.length > 1 && parent && Object.keys(parent).length === 0) delete j[keyPath[0]];
    }
  }
  // El PATH de cada servidor MCP es de la máquina: Claude Code hereda el del sistema.
  const stripPath = (v) => {
    if (Array.isArray(v)) v.forEach(stripPath);
    else if (v && typeof v === 'object') {
      if (v.env && typeof v.env === 'object') delete v.env.PATH;
      Object.values(v).forEach(stripPath);
    }
  };
  stripPath(j);
  return JSON.stringify(walkStrings(j, toTemplate), null, 2) + '\n';
}

function deepMerge(base, over) {
  if (!base || typeof base !== 'object' || Array.isArray(base) || !over || typeof over !== 'object' || Array.isArray(over)) return over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = deepMerge(base[k], v);
  return out;
}

function isText(buf) {
  return buf.length < 2 * 1024 * 1024 && !buf.subarray(0, 8000).includes(0);
}

function loadAllowlist() {
  if (!fs.existsSync(ALLOWLIST_FILE)) return [];
  return fs.readFileSync(ALLOWLIST_FILE, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

function scanSecrets(root) {
  const allow = loadAllowlist();
  const hits = [];
  const visit = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { visit(p); continue; }
      const rel = fwd(path.relative(REPO, p));
      if (allow.some((a) => rel === a || rel.startsWith(a.endsWith('/') ? a : a + '/'))) continue;
      const buf = fs.readFileSync(p);
      if (!isText(buf)) continue;
      const text = buf.toString('utf8');
      for (const [name, re] of SECRET_PATTERNS) {
        const m = re.exec(text);
        if (m) {
          const line = text.slice(0, m.index).split('\n').length;
          hits.push(`${rel}:${line}  [${name}]`);
        }
      }
    }
  };
  visit(root);
  return hits;
}

// ---------- export ----------
function exportConfig() {
  if (!fs.existsSync(CLAUDE_HOME)) die(`No existe ${CLAUDE_HOME}`);
  log(`Exportando ${CLAUDE_HOME} -> ${MIRROR}`);
  fs.rmSync(MIRROR, { recursive: true, force: true });
  fs.mkdirSync(MIRROR, { recursive: true });

  for (const f of FILES) {
    const src = path.join(CLAUDE_HOME, f);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(MIRROR, f);
    if (f.endsWith('.json')) fs.writeFileSync(dst, sanitizeJson(f, fs.readFileSync(src, 'utf8')));
    else fs.copyFileSync(src, dst);
    log(`  + ${f}`);
  }

  const external = [];
  for (const d of DIRS) {
    const srcDir = path.join(CLAUDE_HOME, d);
    if (!fs.existsSync(srcDir)) continue;
    const copy = (s, dst) => { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(s, dst); };
    if (d !== 'skills') { copyTree(srcDir, path.join(MIRROR, d), copy); log(`  + ${d}/`); continue; }

    for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || SKIP_SKILLS.has(ent.name) || skipEntry(ent.name)) continue;
      const skillDir = path.join(srcDir, ent.name);
      // Una skill que es un clon limpio de un repo público se guarda como referencia, no como copia.
      if (fs.existsSync(path.join(skillDir, '.git'))) {
        const repo = gitOut(skillDir, ['remote', 'get-url', 'origin']);
        const commit = gitOut(skillDir, ['rev-parse', 'HEAD']);
        const untracked = gitOut(skillDir, ['ls-files', '--others', '--exclude-standard']);
        const clean = run('git', ['-C', skillDir, 'diff', '--ignore-cr-at-eol', '--quiet']).status === 0;
        if (repo && commit && clean && untracked === '') {
          external.push({ name: ent.name, repo, commit });
          log(`  → skills/${ent.name} (externa: ${repo})`);
          continue;
        }
        log(`  ! skills/${ent.name} tiene cambios locales: se copia su contenido`);
      }
      copyTree(skillDir, path.join(MIRROR, 'skills', ent.name), copy);
    }
    log('  + skills/');
  }
  fs.writeFileSync(EXTERNAL_FILE, JSON.stringify(external, null, 2) + '\n');

  const hits = scanSecrets(MIRROR);
  if (hits.length) {
    console.error('\nPosibles secretos detectados (no se publicará nada hasta revisarlos):');
    hits.forEach((h) => console.error('  ' + h));
    die(`Quita el secreto de ~/.claude, o si es un falso positivo añade la ruta a ${path.basename(ALLOWLIST_FILE)}.`);
  }
  log('✔ Exportado. Escaneo de secretos: limpio.');
}

// ---------- install ----------
function installConfig() {
  if (!fs.existsSync(MIRROR)) die('El repo no tiene carpeta claude/: ejecuta antes "export" o "pull".');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const backupRoot = path.join(CLAUDE_HOME, 'backups', `claude-config-${stamp}`);
  let written = 0, backedUp = 0;
  log(`${DRY ? '[simulación] ' : ''}Instalando ${MIRROR} -> ${CLAUDE_HOME}`);

  const place = (rel, content) => {
    const dst = path.join(CLAUDE_HOME, rel);
    const exists = fs.existsSync(dst);
    if (exists && Buffer.compare(fs.readFileSync(dst), Buffer.from(content)) === 0) return;
    if (DRY) { log(`  ${exists ? '~' : '+'} ${fwd(rel)}`); written++; return; }
    if (exists) {
      const b = path.join(backupRoot, rel);
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.copyFileSync(dst, b);
      backedUp++;
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, content);
    written++;
  };

  copyTree(MIRROR, CLAUDE_HOME, (s) => {
    const rel = path.relative(MIRROR, s);
    let content = fs.readFileSync(s);
    if (!rel.includes(path.sep) && rel.endsWith('.json')) {
      let j = walkStrings(JSON.parse(content.toString('utf8')), fromTemplate);
      // settings.json se fusiona: se conservan las claves locales que el repo no define.
      const local = path.join(CLAUDE_HOME, rel);
      if (rel === 'settings.json' && fs.existsSync(local)) {
        try { j = deepMerge(JSON.parse(fs.readFileSync(local, 'utf8').replace(/^﻿/, '')), j); } catch { /* local corrupto: se sustituye */ }
      }
      content = Buffer.from(JSON.stringify(j, null, 2) + '\n');
    }
    place(rel, content);
  });

  // Skills externas (repos públicos fijados a un commit).
  const external = fs.existsSync(EXTERNAL_FILE) ? JSON.parse(fs.readFileSync(EXTERNAL_FILE, 'utf8')) : [];
  for (const { name, repo, commit } of external) {
    if (!/^[\w.-]+$/.test(name) || !/^https:\/\//.test(repo) || !/^[0-9a-f]{40}$/.test(commit)) { log(`  ! entrada externa inválida: ${name}`); continue; }
    const dst = path.join(CLAUDE_HOME, 'skills', name);
    if (DRY) { log(`  git skills/${name} @ ${commit.slice(0, 7)}`); continue; }
    if (!fs.existsSync(dst)) {
      git(['clone', '--quiet', repo, dst]);
    } else if (!fs.existsSync(path.join(dst, '.git'))) {
      log(`  ! skills/${name} existe y no es un repo git: se deja como está`); continue;
    } else {
      git(['-C', dst, 'fetch', '--quiet', 'origin'], { allowFail: true });
    }
    git(['-C', dst, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', commit], { allowFail: true });
    log(`  ✓ skills/${name} @ ${commit.slice(0, 7)}`);
  }

  // Dependencias npm que se excluyeron del repo (node_modules).
  const locks = [];
  const findLocks = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.isDirectory()) findLocks(path.join(dir, ent.name));
      else if (ent.name === 'package-lock.json') locks.push(path.relative(MIRROR, dir));
    }
  };
  if (fs.existsSync(path.join(MIRROR, 'skills'))) findLocks(path.join(MIRROR, 'skills'));
  for (const rel of locks) {
    const dir = path.join(CLAUDE_HOME, rel);
    if (fs.existsSync(path.join(dir, 'node_modules'))) continue;
    if (DRY) { log(`  npm ci en ${fwd(rel)}`); continue; }
    log(`  npm ci en ${fwd(rel)}…`);
    // Comando fijo sin datos externos: shell necesario para npm.cmd en Windows.
    const r = spawnSync('npm ci --no-audit --no-fund --loglevel=error', { cwd: dir, stdio: 'inherit', shell: true });
    if (r.status !== 0) log(`  ! npm ci falló en ${fwd(rel)}: ejecútalo a mano`);
  }

  log(DRY
    ? `\n[simulación] ${written} archivo(s) cambiarían. No se ha escrito nada.`
    : `\n✔ Instalado: ${written} archivo(s) actualizados${backedUp ? `, copia de lo sustituido en ${backupRoot}` : ''}.`);
}

// ---------- push / pull ----------
function push() {
  exportConfig();
  git(['add', '-A']);
  if (run('git', ['diff', '--cached', '--quiet']).status === 0) { log('Sin cambios que subir.'); return; }
  const msg = args[1] && !args[1].startsWith('--') ? args[1] : `sync: ${os.hostname()} ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  git(['commit', '--quiet', '-m', msg]);
  git(['pull', '--rebase', '--quiet']);
  git(['push', '--quiet']);
  log('✔ Subido a GitHub.');
}

function pull() {
  git(['pull', '--rebase', '--autostash', '--quiet']);
  installConfig();
}

switch (cmd) {
  case 'export': exportConfig(); break;
  case 'install': installConfig(); break;
  case 'push': push(); break;
  case 'pull': pull(); break;
  default:
    log('Uso: node sync.mjs <export|install|push|pull> [--dry-run] ["mensaje de commit"]');
    process.exit(cmd ? 1 : 0);
}
