import { estimateCost } from '../../web/server/personal/meter.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { remoteProfiles, connect, bindTools } from '../../web/server/personal/bridge.mjs';
import { assemble, generate, Runs } from '../../web/server/personal/engine.mjs';

const marker = '  Тест 0123\n\n**текст**\n ';
test('OpenCode import offers only enabled remote addresses without credentials or commands', () => {
  const store = new Profile(':memory:');
  store.secret('go', 'synthetic-key');
  const config = {
    game: { type:'remote', url:'http://127.0.0.1:49100/mcp', headers:{ Authorization:'Bearer do-not-copy' } },
    disabled: { type:'remote', enabled:false, url:'https://disabled.example/' },
    query: { type:'remote', url:'https://example.test/mcp?token=redacted' },
    path: { type:'remote', url:'https://example.test/synthetic-key' },
    env: { type:'remote', url:'https://example.test/{env:TOKEN}' },
    process: { type:'local', command:['unused'] },
  };
  assert.deepEqual(remoteProfiles(`{// comment
    "mcp":${JSON.stringify(config)},
  }`, store), [{ name:'game', url:'http://127.0.0.1:49100/mcp' }]);
  assert.throws(() => remoteProfiles('{"mcp":{}}', store), /noRemote/);
  assert.throws(() => remoteProfiles('{"mcp":', store), /schema/);
  store.db.close();
});

const reader = { name: 'projectInfo', description: 'Project title', annotations: { readOnlyHint: true },
  inputSchema: { type: 'object', properties: { clientId: { type: 'string', enum: ['a','b'] } } } };

function response(index) {
  const deltas = index ? [{ content: 'Studio A' }] : [{ content: 'Читаю' }, { tool_calls: [
    { index: 0, id: 'tool-1', type: 'function', function: { name: reader.name, arguments: '{"clientId":"a"}' } },
  ] }];
  const payload = [...deltas, {}].map((delta, i) => 'data: ' + JSON.stringify({
    id: 'answer', model: 'deepseek-fixture', created: 1, object: 'chat.completion.chunk',
    choices: [{ index: 0, delta, finish_reason: i < deltas.length ? null : index ? 'stop' : 'tool_calls' }],
    usage: i === deltas.length ? { prompt_tokens: 32, completion_tokens: 3, total_tokens: 35 } : undefined,
  }) + '\n\n').join('') + 'data: [DONE]\n\n';
  return new Response(payload, { headers: { 'content-type': 'text/event-stream' } });
}

test('OpenCode sends only approved tools, a single system message and a real MCP result', async t => {
  const calls = [];
  let connected = true;
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    let body = '';
    for await (const data of req) body += data;
    const { method, params, id } = JSON.parse(body);
    if (id === undefined) { res.writeHead(202).end(); return; }
    let result;
    if (method === 'initialize') result = { protocolVersion: params.protocolVersion,
      capabilities: { tools: {} }, serverInfo: { name: 'test', version: '1' } };
    if (method === 'tools/list') result = { tools: connected ? [reader, { ...reader, name: 'other' }] : [] };
    if (method === 'tools/call') {
      calls.push(params);
      result = { content: [{ type: 'text', text: 'Studio A' }] };
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const bridge = await connect({ url: 'http://127.0.0.1:' + server.address().port }, '', () => {});
  t.after(() => bridge.close());
  const tools = bindTools(bridge.catalog, 'a', [bridge.catalog[0].signature]);
  const plan = { kind: 'work', provider: 'go', key: 'dummy', model: 'deepseek-fixture', session: '1',
    request: assemble({ input: 'Проект?', blocks: [], system: marker, attachments: [] }), tools, bridge, target: 'a' };
  const received = [], events = [];
  const callbacks = { clean: x => x, event: e => events.push(e), send: async req => {
    received.push(await req.json());
    return response(received.length - 1);
  } };
  const preview = await generate(plan, { ...callbacks, preview: true, signal: new AbortController().signal });
  assert.equal(received.length + calls.length, 0);
  const runs = new Runs();
  const running = runs.start({ ...plan, confirm: preview.fingerprint }, callbacks);
  await assert.rejects(runs.start({ ...plan, session: '2' }, callbacks), /busy/);
  await running;
  assert.equal(received.length, 2);
  assert.deepEqual(received[0], preview.body);
  for (const body of received) {
    assert.deepEqual(body.messages.filter(m => m.role === 'system'), [{ role: 'system', content: marker }]);
    assert.deepEqual(body.tools.map(item => item.function.name), [reader.name]);
  }
  assert.equal(received[1].messages.at(-1).content, 'Studio A');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].arguments.clientId, 'a');
  assert.deepEqual(events.filter(e => e.kind === 'delta').map(e => e.text), ['Читаю', 'Studio A']);
  assert.equal(events.filter(e => e.kind === 'result' && e.status === 'ok').length,1);
  assert.equal(events.filter(e => e.kind === 'request' && e.confirmed).length,1);
  await assert.rejects(bridge.call(tools[0], 'a', { clientId: 'b' }, new AbortController().signal), /lost/);
  const store = new Profile(':memory:');
  const runtime = new Runtime(store,() => {});
  const profile = { name:'Local',url:'http://127.0.0.1:' + server.address().port,sse:false };
  const id = await runtime.profile({ ...profile, token:'credential-1' });
  await runtime.configure({ profile:id, approved:[bridge.catalog[0].signature] });
  const next = await runtime.profile({ ...profile,id,token:'credential-2' });
  assert.notEqual(id,next);
  assert.equal(runtime.bridges.has(id),false);
  assert.deepEqual(runtime.state().profiles[0].approved,[]);
  store.secrets.clear();
  await assert.rejects(runtime.profile({ ...profile,id:next }),/denied/);
  await runtime.configure({ profile:next });
  store.db.close();
  connected = false;
  await assert.rejects(bridge.call(tools[0], 'a', {}, new AbortController().signal), /lost/);
  assert.equal(calls.length, 1);
});

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Profile } from '../../web/server/personal/storage.mjs';
import { Runtime } from '../../web/server/personal/runtime.mjs';
import { quotaWindows } from '../../web/server/personal/meter.mjs';
import { redact } from '../../web/server/personal/boundary.mjs';
import { Knowledge, inspectDatabase } from '../../web/server/personal/knowledge.mjs';

test('local history survives interruption without retaining raw snapshots or tool responses', () => {
  const path = join(mkdtempSync(join(tmpdir(),'roblox-')), 'profile.sqlite');
  const profile = new Profile(path);
  const session = crypto.randomUUID();
  profile.begin('run',session);
  profile.append({ session, kind:'request', body:{ secret:'fixture' } });
  profile.append({ session, kind:'result', text:'temporary' });
  profile.append({ session, kind:'message', text:'saved' });
  profile.secret('jev','test-key');
  const row = { account:profile.account('jev'), attempt:'1', provider:'jev', session, ms:10 };
  const pricing = { input: '0.000001', output: '0.000002' };
  const usage = { inputTokens: 10, outputTokens: 7 };
  assert.equal(estimateCost('go', pricing, usage), undefined);
  assert.equal(estimateCost('openrouter', pricing, { ...usage,cacheReadInputTokens:1 }), undefined);
  assert.equal(estimateCost('openrouter', { ...pricing,output:'-1' }, usage), undefined);
  assert.equal(estimateCost('openrouter', pricing, usage).toFixed(6), '0.000024');
  profile.charge({ ...row, usage, estimate:0.01 });
  profile.charge({ ...row, actual:0.001 });
  profile.charge({ ...row, actual:0.001 });
  profile.charge({ ...row, attempt:'2', actual:0.002 });
  profile.db.close();
  const restored = new Profile(path);
  restored.secret('jev','test-key');
  assert.deepEqual(restored.costs().map(c => [c.actual,c.estimate]),[[0.002,undefined],[0.001,undefined]]);
  assert.equal(restored.costs().find(item => item.attempt === '1').input, 10);
  restored.secret('jev','different');
  assert.equal(restored.costs().length,0);
  const history = restored.list(session);
  assert.equal(history[0].body,undefined);
  assert.equal(history[1].text,undefined);
  assert.equal(history[2].text,'saved');
  assert.equal(history[3].status,'interrupted');
  restored.db.close();
  assert.throws(() => inspectDatabase(path));
});

test('preview with no account stays local, no hidden context enters the conversation', async () => {
  const store = new Profile(':memory:');
  const runtime = new Runtime(store,() => {});
  const packet = { session:crypto.randomUUID(), kind:'work', provider:'go', target:'', model:'—', input:'test', attachments:[], blocks:[] };
  await runtime.action('prompts',{ ...runtime.state().prompts,main:marker });
  const work = await runtime.preview(packet);
  assert.equal(work.body.messages[0].content,marker);
  const chat = await runtime.preview({ ...packet,kind:'chat' });
  assert.deepEqual(chat.body.messages,[{role:'user',content:'test'}]);
  assert.equal(chat.body.tools?.length ?? 0,0);
  assert.throws(() => runtime.start(packet), /model/);
  assert.equal(store.list(packet.session).length,0);
  store.db.close();
});

test('mask credentials and parse only reported Go windows', () => {
  assert.doesNotMatch(JSON.stringify(redact({ one:'Authorization: Bearer private',two:'{"password":"private"}',token:'private',value:'key123' },['key123'])),/private|key123/);
  const data = quotaWindows({ usage: { weekly:{percent:42,resetsAt:'2030-01-01T10:00:00Z'} } });
  assert.deepEqual(Object.keys(data),['weekly']);
  assert.equal(data.weekly.usedPercent,42);
});

import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { importArchive } from '../../web/server/personal/archive.mjs';

test('disconnect invalidates an unfinished RAG probe and choosing an index blocks the previous service', async t => {
  const store = new Profile(':memory:');
  const root = mkdtempSync(join(tmpdir(), 'rag-'));
  const rag = new Knowledge(root, store);
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; store.db.close(); });
  let release;
  let entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const slow = new Promise(resolve => { release = resolve; });
  const health = () => Response.json({ ok:true, version:1, active_version:'A' });
  globalThis.fetch = () => { entered(); return slow; };
  const probing = rag.detect();
  await ready;
  rag.disconnect();
  release(health());
  await assert.rejects(probing, /cancel/);
  assert.equal(store.get('knowledge'),null);
  globalThis.fetch = async () => health();
  await rag.detect();
  const file = join(root, 'second.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE meta(key, value);
    INSERT INTO meta VALUES ('active_version','B');
    CREATE TABLE kb_version(version_id);
    INSERT INTO kb_version VALUES ('B');
    CREATE TABLE document(version_id);
    INSERT INTO document VALUES ('B');
    CREATE TABLE card(version_id);`);
  db.close();
  assert.equal((await rag.detect(undefined,file)).version, 'B');
  let requests = 0;
  globalThis.fetch = async () => { requests++; return health(); };
  await assert.rejects(rag.search('local only'), /database/);
  assert.equal(requests, 0);
  assert.equal(store.get('knowledge'),null);
});

test('explicit migration backs up the new profile and imports only visible OpenCode text once', async () => {
  const root = mkdtempSync(join(tmpdir(),'archive-'));
  const source = join(root,'source.db');
  const db = new DatabaseSync(source);
  db.exec(`
    CREATE TABLE session_v2(id,title,time_created);
    CREATE TABLE session_message(id,session_id,type,time_created,seq,data);
    CREATE TABLE session_part(session_id,message_id,type,ordinal,data);
    INSERT INTO session_v2 VALUES ('s','test',10);
    INSERT INTO session_message VALUES ('m1','s','user',12,0,'{"text":"question"}'),
      ('m2','s','assistant',14,1,'{"content":[{"type":"reasoning","text":"hidden"},{"type":"text","text":"end"}]}');
    INSERT INTO session_part VALUES ('s','m2','text',0,'{"text":"answer"}'),('s','m2','tool',1,'{"text":"hidden"}');
  `);
  db.close();
  const original = readFileSync(source);
  const store = new Profile(join(root,'personal.sqlite'));
  const runtime = new Runtime(store,() => {});
  assert.equal(await importArchive(store,root,source),1);
  assert.equal(await importArchive(store,root,source),0);
  assert.equal(readdirSync(root).filter(name => name.startsWith('before-import-')).length,2);
  assert.deepEqual(readFileSync(source),original);
  const [chat] = runtime.state().sessions;
  assert.ok(chat.archive);
  assert.deepEqual(store.list(chat.session).map(item => [item.kind,item.text,item.time]), [
    ['input','question',12],['message','answer\nend',14],
  ]);
  assert.equal(runtime.busy,false);
  store.db.close();
});

test('images stay inline, changes invalidate confirmation, no implicit retries or paid explanations', async () => {
  const attachment = { type:'image/png', data:'data:image/png;base64,iVBORw0KGgo=', name:'pixel.png' };
  const make = input => ({ kind:'chat',provider:'go',key:'test',model:'fixture',tools:[],attachments:[attachment],
    request:assemble({ blocks:[], input, attachments:[attachment] }) });
  let calls = 0;
  const callbacks = { clean:value => value, signal:new AbortController().signal, event:() => {},
    send:async () => { calls++; return response(1); } };
  const preview = await generate(make('first'),{ ...callbacks, preview:true });
  assert.equal(preview.body.messages.at(-1).content.at(-1).image_url.url,attachment.data);
  assert.deepEqual(preview.origins[0].files,['pixel.png']);
  await assert.rejects(generate({ ...make('changed'), confirm:preview.fingerprint },callbacks), /stale/);
  assert.equal(calls,0);
  await generate({ ...make('first'), confirm:preview.fingerprint },callbacks);
  assert.equal(calls,1);
  assert.throws(() => assemble({ blocks:[],input:'file',attachments:[{ ...attachment,data:'https://example.invalid' }] }),/format/);
  assert.throws(() => assemble({ blocks:[],input:'file',attachments:[{ ...attachment,type:'audio/ogg' }] }),/format/);
});

test('enterprise policy prevents external traffic, failed replacement preserves the previous vault entry', async t => {
  const path = join(mkdtempSync(join(tmpdir(),'vault-')),'profile.sqlite');
  const vault = { encryptString:s => Buffer.from(s).reverse(), decryptString:b => b.reverse().toString() };
  const store = new Profile(path, vault);
  const runtime = new Runtime(store,() => {});
  const original = globalThis.fetch;
  const previous = process.env.OPENCHAMBER_ENTERPRISE_MODE;
  const restore = () => {
    if (previous == null) delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
    else process.env.OPENCHAMBER_ENTERPRISE_MODE = previous;
  };
  t.after(() => { globalThis.fetch = original; restore(); });
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(null,{status:401}); };
  process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
  await assert.rejects(runtime.action('provider',{ provider:'go',key:'fixture-one' }),/policy/);
  assert.equal(calls,0);
  restore();
  store.secret('go','fixture-one');
  await assert.rejects(runtime.action('provider',{ provider:'go',key:'fixture-two' }));
  assert.equal(calls,1);
  assert.equal(store.secrets.get('go'),'fixture-one');
  assert.doesNotMatch(JSON.stringify(runtime.state()),/fixture-one|fixture-two/);
  store.db.close();
  const temporary = new Profile(path);
  assert.equal(temporary.vaultError,true);
  temporary.secret('go','ephemeral');
  temporary.db.close();
  const reopened = new Profile(path,vault);
  assert.equal(reopened.secrets.get('go'),'fixture-one');
  reopened.db.close();
});

test('go meters keep the last observation when the provider rate limits refreshes', async t => {
  const store = new Profile(':memory:');
  const runtime = new Runtime(store, () => {});
  store.secret('go','fixture');
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; store.db.close(); });
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 3) return new Response(null,{status:429,headers:{ 'retry-after':'90' }});
    return Response.json({usage:{rolling:{percent:20*calls,resetsAt:'2030-01-01T10:00:00Z'}}});
  };
  await Promise.all([runtime.action('quota'),runtime.action('quota')]);
  assert.equal(calls,1);
  assert.equal(runtime.state().quota.windows['5h'].usedPercent,20);
  runtime.quota.until = 0;
  await runtime.action('quota');
  assert.equal(runtime.state().quota.windows['5h'].usedPercent,40);
  runtime.quota.until = 0;
  await runtime.action('quota');
  await runtime.action('quota');
  assert.equal(calls,3);
  assert.equal(runtime.state().quota.error,'rate');
  assert.equal(runtime.state().quota.windows['5h'].usedPercent,40);
});

test('explanation input is temporary and the draft guard rejects credentials', async () => {
  const store = new Profile(':memory:');
  const runtime = new Runtime(store,() => {});
  store.secret('go','fixture-secret');
  assert.equal(await runtime.action('safeText','draft'),true);
  assert.equal(await runtime.action('safeText','copy fixture-secret'),false);
  assert.equal(await runtime.action('safeText','Authorization: Bearer marker'),false);
  const session = crypto.randomUUID();
  store.append({ session,mode:'explain',kind:'input',text:'raw-marker' });
  assert.equal(store.list(session)[0].text,'raw-marker');
  assert.doesNotMatch(store.db.prepare('SELECT data FROM events').get().data,/raw-marker/);
  await runtime.action('forget',session);
  assert.equal(store.list(session)[0].text,undefined);
  store.db.close();
});

test('a malformed paid JEV result fails and still counts once', async t => {
  const store = new Profile(':memory:');
  const session = crypto.randomUUID();
  store.set('sessions',[{session,kind:'chat'}]);
  store.secret('jev','test-key');
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; store.db.close(); });
  globalThis.fetch = async () => Response.json({answers:{category:{choice:'invalid'}},usage:{cost_usd:0.000002}});
  const end = Promise.withResolvers();
  const runtime = new Runtime(store,item => { if (item.kind === 'end') end.resolve(item.status); });
  await runtime.action('start',{session,kind:'jev',provider:'jev',target:'',model:'',input:'Classify',blocks:[],attachments:[]});
  assert.equal(await end.promise,'schema');
  assert.deepEqual(store.costs().map(row => row.actual),[0.000002]);
});
