import { DatabaseSync } from 'node:sqlite';
import { isRecord, isString } from '../lib/shared/object-guards.ts';
import { digest, fail, redact } from './boundary.mjs';

export class Profile {
  secrets = new Map();
  memory = new Map();
  constructor(path, vault) {
    this.db = new DatabaseSync(path);
    this.vault = vault;
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS prefs(name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS vault(name TEXT PRIMARY KEY, encrypted BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, id TEXT UNIQUE, session TEXT, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS by_session ON events(session,seq);
      CREATE TABLE IF NOT EXISTS costs(account TEXT, operation TEXT, data TEXT NOT NULL, PRIMARY KEY(account,operation));
      CREATE TABLE IF NOT EXISTS pending(id TEXT PRIMARY KEY, session TEXT, started INTEGER);
    `);
    for (const { name, encrypted } of this.db.prepare('SELECT * FROM vault').all()) {
      try { this.secrets.set(name, vault.decryptString(Buffer.from(encrypted))); }
      catch { this.vaultError = true; }
    }
    this.db.exec('BEGIN IMMEDIATE');
    for (const row of this.db.prepare('SELECT * FROM pending').all()) {
      this.append({ session: row.session, run: row.id, kind: 'end', status: 'interrupted' });
      this.done(row.id);
    }
    this.db.exec('COMMIT');
  }

  get(name, fallback) {
    const row = this.db.prepare('SELECT value FROM prefs WHERE name=?').get(name);
    return row ? JSON.parse(row.value) : fallback;
  }

  set(name, value) {
    this.db.prepare('INSERT OR REPLACE INTO prefs VALUES (?,?)').run(name, JSON.stringify(value));
  }

  secret(name, value) {
    if (value === undefined) return;
    if (value && this.vault) this.db.prepare('INSERT OR REPLACE INTO vault VALUES (?,?)').run(name, this.vault.encryptString(value));
    else if (!value) this.db.prepare('DELETE FROM vault WHERE name=?').run(name);
    if (value) this.secrets.set(name, value);
    else this.secrets.delete(name);
  }

  account(name) {
    const key = this.secrets.get(name);
    return key ? digest([name, key]).slice(0, 24) : null;
  }

  clean(value) {
    const secrets = [...this.secrets.values()];
    const collect = item => {
      if (Array.isArray(item)) { for (const child of item) collect(child); return; }
      if (!isRecord(item)) return;
      for (const [key, child] of Object.entries(item)) {
        if (isString(child) && /^(?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|client[_-]?secret|secret|password|authorization|api[_-]?key)$/i.test(key) && child) secrets.push(child);
        else collect(child);
      }
    };
    for (const raw of this.secrets.values()) {
      try { collect(JSON.parse(raw)); } catch { continue; }
    }
    return redact(value, secrets);
  }

  begin(id, session) { this.db.prepare('INSERT INTO pending VALUES (?,?,?)').run(id, session, Date.now()); }
  done(id) { this.db.prepare('DELETE FROM pending WHERE id=?').run(id); }

  append(value) {
    const item = { ...value, id: crypto.randomUUID(), time: value.time ?? Date.now() };
    const { body, ...meta } = item;
    delete meta.origins;
    delete meta.args;
    delete meta.description;
    delete meta.comparison;
    delete meta.references;
    const temporary = meta.kind === 'result' || meta.mode === 'explain' && ['input','message'].includes(meta.kind);
    if (temporary) delete meta.text;
    const seq = this.db.prepare('INSERT INTO events(id,session,data) VALUES (?,?,?)').run(item.id, item.session, JSON.stringify(meta)).lastInsertRowid;
    if (body || temporary || item.kind === 'tool') this.memory.set(item.id, item);
    return { ...item, seq };
  }

  list(session, after = 0, through = Number.MAX_SAFE_INTEGER) {
    return this.db.prepare('SELECT seq,id,data FROM events WHERE session=? AND seq>? AND seq<=? ORDER BY seq')
      .all(session, after, through).map(row => ({ ...(this.memory.get(row.id) ?? JSON.parse(row.data)), seq: row.seq }));
  }

  forget(session) {
    for (const [id, item] of this.memory) if (item.session === session) this.memory.delete(id);
  }

  charge({ account, attempt, operation = attempt, session, run, model, provider, kind, usage, ms, firstToken, actual, estimate, time = Date.now() }) {
    if (!account || !operation) fail('schema');
    const old = this.db.prepare('SELECT data FROM costs WHERE account=? AND operation=?').get(account, operation);
    const current = old && JSON.parse(old.data);
    if (current) {
      if (current.actual != null || (current.ms != null && actual == null)) return;
      time = current.time;
    }
    const received = { account, attempt, session, operation, run, model, provider, kind, time, ms, firstToken,
      input: usage?.inputTokens, output: usage?.outputTokens, cacheRead: usage?.cacheReadInputTokens,
      cacheWrite: usage?.cacheWriteInputTokens, actual, estimate };
    const row = { ...current, ...Object.fromEntries(Object.entries(received).filter(([,v]) => v != null)) };
    if (row.actual != null) delete row.estimate;
    this.db.prepare('INSERT OR REPLACE INTO costs VALUES (?,?,?)').run(account, operation, JSON.stringify(row));
  }

  costs() {
    return this.db.prepare('SELECT data FROM costs ORDER BY rowid DESC').all().map(row => JSON.parse(row.data))
      .filter(row => row.account === this.account(row.provider)).sort((a,b) => b.time - a.time);
  }
}
