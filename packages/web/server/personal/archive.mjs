import { DatabaseSync, backup } from 'node:sqlite';
import { join } from 'node:path';
import { isString } from '../lib/shared/object-guards.ts';
import { digest, fail } from './boundary.mjs';

export async function importArchive(store, root, source) {
  let db;
  try {
    db = new DatabaseSync(source, { readOnly: true });
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
    if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') fail('database');
    const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name));
    if (!tables.has('session_v2') || !tables.has('session_message')) fail('database');
    const chats = db.prepare('SELECT id,title FROM session_v2 ORDER BY time_created');
    const messages = db.prepare("SELECT id,type,time_created,data FROM session_message WHERE session_id=? AND type IN ('user','assistant') ORDER BY seq");
    const parts = tables.has('session_part') && db.prepare("SELECT data FROM session_part WHERE session_id=? AND message_id=? AND type='text' ORDER BY ordinal");
    await backup(store.db, join(root, 'before-import-' + crypto.randomUUID() + '.sqlite'));
    const sessions = store.get('sessions', []);
    const seen = new Set(sessions.map(item => item.archive));
    let count = 0;
    store.db.exec('BEGIN IMMEDIATE');
    try {
      for (const chat of chats.iterate()) {
        const archive = digest(['OpenCode', chat.id]);
        if (seen.has(archive)) continue;
        const session = crypto.randomUUID();
        let added = false;
        for (const row of messages.iterate(chat.id)) {
          const user = row.type === 'user';
          const data = JSON.parse(row.data);
          const content = user ? [data.text] : [
            ...(parts ? parts.all(chat.id, row.id).map(part => JSON.parse(part.data).text) : []),
            ...(Array.isArray(data.content) ? data.content.filter(part => part.type === 'text').map(part => part.text) : []),
          ];
          const text = content.filter(isString).join('\n');
          if (!text.trim()) continue;
          store.append({ session, mode:'archive', kind:user ? 'input' : 'message', model:'OpenCode',
            time:row.time_created, text:store.clean(text) });
          if (added) continue;
          added = true;
          seen.add(archive);
          sessions.push({ archive, session, kind:'chat', target:'', title:store.clean(chat.title || text.slice(0,64)) });
          count++;
        }
      }
      store.set('sessions',sessions);
      store.db.exec('COMMIT');
      return count;
    } catch (error) {
      store.db.exec('ROLLBACK');
      throw error;
    }
  } catch { fail('database'); }
  finally { db?.close(); }
}
