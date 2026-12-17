import { isString } from '../lib/shared/object-guards.ts';
import { DatabaseSync, backup } from 'node:sqlite';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { access, mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { checkPolicy, fail } from './boundary.mjs';

const exists = file => access(file).then(() => true, () => false);
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const configPath = home => join(home, 'config', 'executor-rag.json');

export function inspectDatabase(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') fail('database');
    const version = db.prepare("SELECT value FROM meta WHERE key='active_version'").get()?.value;
    if (!version || !db.prepare('SELECT 1 FROM kb_version WHERE version_id=?').get(version)) fail('database');
    const count = query => db.prepare(query).get(version).n;
    const documents = count('SELECT count(*) n FROM document WHERE version_id=?');
    const cards = count('SELECT count(*) n FROM card WHERE version_id=?');
    if (!documents) fail('empty');
    return { version, documents, cards };
  } finally { db.close(); }
}

function interpreter(home) {
  return join(home, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
}

async function cli(home, data, args, signal) {
  checkPolicy();
  if (!await exists(interpreter(home))) fail('python');
  const program = [
    'import json,sys,runpy,os',
    'sys.path.insert(0, os.path.join(os.getcwd(),"src"))',
    'sys.argv=["executor-rag",*json.loads(sys.stdin.buffer.read())]',
    'runpy.run_module("executor_rag.cli",run_name="__main__")',
  ].join(';');
  const env = Object.fromEntries(['SYSTEMROOT','WINDIR','TEMP','TMP','PATH','HOME','USERPROFILE','LANG']
    .filter(key => process.env[key]).map(key => [key, process.env[key]]));
  return new Promise((resolveResult, reject) => {
    const child = spawn(interpreter(home), ['-I', '-X', 'utf8', '-c', program], {
      cwd: home, signal, windowsHide: true, timeout: args[0] === 'update' ? 1800000 : 30000,
      env: { ...env, EXECUTOR_RAG_HOME: data, EXECUTOR_RAG_DB: join(data,'data','executor-rag.db') },
      stdio: ['pipe','pipe','ignore'],
    });
    let text = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { text += chunk; if (text.length > 8_000_000) child.kill(); });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(args));
    child.on('error', reject);
    child.on('close', code => {
      if (code !== 0) return reject(Object.assign(new Error(), { personalCode: 'database' }));
      try { resolveResult(JSON.parse(text)); } catch (error) { reject(error); }
    });
  });
}

export class Knowledge {
  operation = new AbortController();
  constructor(root, store) {
    this.root = root;
    this.store = store;
    this.connection = store.get('knowledge', null);
  }

  change() {
    this.operation.abort();
    this.operation = new AbortController();
    this.store.set('knowledge', null);
    this.connection = null;
    return this.operation.signal;
  }

  disconnect() {
    this.change();
    this.home = undefined;
    this.candidate = undefined;
  }

  async detect(selected, database) {
    const saved = this.connection?.data ? this.connection : this.store.get('knowledgeCopy');
    const signal = this.change();
    this.candidate = undefined;
    const homes = [selected, process.env.EXECUTOR_RAG_HOME, join(homedir(),'Projects','executor-rag')].filter(Boolean);
    const home = homes[0];
    const config = await json(configPath(home)).catch(() => ({}));
    const port = Number(process.env.EXECUTOR_RAG_SERVICE_PORT || config.service?.port || 9935);
    const url = 'http://127.0.0.1:' + port;
    if (signal.aborted) fail('cancel');
    if (!selected && !database) {
      const health = await fetch(url + '/health', { signal: AbortSignal.any([signal, AbortSignal.timeout(1600)]), redirect: 'error' })
        .then(res => res.ok && res.json()).catch(() => null);
      if (signal.aborted) fail('cancel');
      if (health?.ok && health.active_version && health.version) {
        this.connection = { url, version: health.active_version };
        this.store.set('knowledge', this.connection);
        return { version: health.active_version, service: true };
      }
      if (saved?.data && await exists(join(saved.data, 'data','executor-rag.db'))) {
        if (signal.aborted) fail('cancel');
        const info = inspectDatabase(join(saved.data, 'data','executor-rag.db'));
        if (saved.version !== info.version) fail('database');
        this.connection = saved;
        this.store.set('knowledge', saved);
        return info;
      }
    }
    let base = selected || this.home || home;
    if (!selected && !this.home) {
      for (const path of homes) if (await exists(configPath(path))) { base = path; break; }
    }
    const cfg = await json(configPath(base)).catch(() => ({}));
    const snapshots = resolve(base, cfg.snapshot_dir || 'data/snapshots');
    const backups = (await readdir(snapshots).catch(() => [])).filter(name => /\.(db|sqlite|sqlite3)$/i.test(name)).sort().reverse();
    const raw = resolve(base, cfg.raw_dir || 'data/raw');
    const file = database || (!selected && process.env.EXECUTOR_RAG_DB) || resolve(base, cfg.db_path || 'data/executor-rag.db');
    const candidates = database ? [file] : [file, ...backups.map(name => join(snapshots, name))];
    const state = { installation: await exists(interpreter(base)), trusted: Boolean(selected || this.home),
      raw: (await readdir(raw).catch(() => [])).length, backups: backups.length };
    if (signal.aborted) fail('cancel');
    if (selected) this.home = selected;
    for (const candidate of candidates) {
      const found = await exists(candidate);
      if (signal.aborted) fail('cancel');
      if (!found) continue;
      try {
        const info = inspectDatabase(candidate);
        this.candidate = candidate;
        return { ...state, ...info, candidate: true, snapshot: candidate !== file || Boolean(database) };
      } catch { state.invalid = true; }
    }
    return state;
  }

  async prepare(restore, materials) {
    if (!this.home) fail('python');
    const home = this.home;
    const source = this.candidate;
    if (restore && !source) fail('database');
    const signal = this.change();
    const data = await mkdtemp(join(this.root, 'knowledge-'));
    await mkdir(join(data,'config'));
    await mkdir(join(data,'data'));
    for (const name of await readdir(join(home,'config'))) {
      if (!/^[\w-]+\.json$/.test(name)) continue;
      let value = await json(join(home,'config',name));
      if (name === 'executor-rag.json') {
        value = { ...value, db_path: 'data/executor-rag.db', raw_dir: 'data/raw', log_dir: 'data/logs',
          runtime_dir: 'data/runtime', snapshot_dir: 'data/snapshots', benchmark_dir: 'data/benchmarks' };
      }
      if (name === 'profiles.json' && (value.profiles?.fast?.use_dense !== false || value.profiles?.fast?.use_rerank !== false)) fail('format');
      if (name === 'sources.json' && materials) {
        value.sources = [{ id: 'personal', ecosystem: 'roblox', authority: 'third_party', type: 'markdown', name: 'Local',
          enabled: true, discovery: { kind: 'local_glob', root: materials, patterns: ['**/*.md','**/*.mdx','**/*.txt'] } }];
      }
      if (name === 'llm.json') value = {};
      await writeFile(join(data, 'config', name), JSON.stringify(value), { mode: 0o600 });
    }
    const path = join(data,'data','executor-rag.db');
    if (signal.aborted) fail('cancel');
    if (restore) {
      const db = new DatabaseSync(source, { readOnly: true });
      try { await backup(db, path); } finally { db.close(); }
    } else await cli(home, data, ['update','--no-embed'], signal);
    if (signal.aborted) fail('cancel');
    const info = inspectDatabase(path);
    this.connection = { home, data, version: info.version };
    this.store.set('knowledgeCopy', this.connection);
    this.store.set('knowledge', this.connection);
    return info;
  }

  async search(query) {
    checkPolicy();
    if (!this.connection || !isString(query) || !query.trim()) fail('database');
    const { signal } = this.operation;
    const { url, home, data, version } = this.connection;
    let payload;
    if (url) {
      const res = await fetch(url + '/v1/search', { method: 'POST', redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]), headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query, profile: 'fast', version }) });
      if (!res.ok) fail('database');
      payload = await res.json();
    } else {
      const result = await cli(home, data, ['search','--json','--context','--profile','fast','--',query], signal);
      payload = { result, context: result.context };
    }
    if (signal.aborted) fail('cancel');
    if (payload.result?.profile !== 'fast' || payload.result.version !== version) fail('database');
    return {
      context: payload.context?.injected ? this.store.clean(payload.context.text) : '',
      results: this.store.clean(payload.result.results.map(row => ({
        title: row.canonical_name || row.title || row.key,
        source: row.url || row.source_url || row.sources?.[0]?.url || row.key,
        text: row.text || [row.signature,row.description,row.summary].filter(Boolean).join('\n') || row.qualified_name || row.key,
      }))),
    };
  }
}
