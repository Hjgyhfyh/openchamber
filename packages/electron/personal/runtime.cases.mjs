import { estimateCost } from '../../web/server/personal/meter.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import './oauth.cases.mjs';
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
    INSERT INTO meta VALUES ('active_version','B'),('schema_version','1');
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

function connectedRuntime(t,emit = () => {}) {
  const store = new Profile(':memory:');
  const session = crypto.randomUUID(), model = 'deepseek-fixture';
  const runtime = new Runtime(store,emit);
  store.secret('go','fixture-key');
  store.set('models:'+store.account('go'),[{id:model,formats:['text']}]);
  store.set('prompts',{ ...runtime.settings(),main:'OUTSIDE-PROMPT' });
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; store.db.close(); });
  return { runtime,store,session,model };
}

test('a pinned selection stays isolated as a work stream advances, including partial calls and 10k events',async t => {
  const { runtime,store,session,model } = connectedRuntime(t);
  const run = crypto.randomUUID();
  const add = row => store.append({session,run,mode:'work',...row});
  const first = add({kind:'input',text:'OUTSIDE-USER'});
  for (let i=0;i<10000;i++) add({kind:'step',status:'stop'});
  add({kind:'tool',call:'a',args:{value:'OUTSIDE-ARGS'}});
  const selected = add({kind:'result',call:'a',text:'INSIDE-RESULT'});
  const data = { session,ids:[selected.id],model };
  const capture = [];
  const started = Promise.withResolvers(), resume = Promise.withResolvers();
  globalThis.fetch = async req => {
    if (!(req instanceof Request)) return Response.json({});
    capture.push(await req.json()); started.resolve(); await resume.promise; return response(1);
  };
  const preview = await runtime.action('explainPreview',data);
  assert.deepEqual(preview.incomplete,[selected.id]);
  assert.equal(capture.length,0);
  add({kind:'message',text:'OUTSIDE-FOLLOWUP'});
  const sending = runtime.action('explainSend',{...data,confirm:preview.fingerprint});
  await started.promise;
  add({kind:'step',status:'stop'});
  resume.resolve();
  assert.equal((await sending).summary,'Studio A');
  assert.equal(capture.length,1);
  assert.match(JSON.stringify(capture),/INSIDE-RESULT/);
  assert.doesNotMatch(JSON.stringify(capture),/OUTSIDE-/);
  assert.equal(capture[0].tools?.length ?? 0,0);
  assert.equal(store.list(session).filter(row => row.mode==='work' && row.kind==='message').length,1);
  const big = add({kind:'input',text:'a'.repeat(32001)});
  const limited = { ...data,ids:[big.id,first.id],limit:2 };
  const next = await runtime.action('explainPreview',limited);
  await assert.rejects(runtime.action('explainSend',{ ...limited,confirm:next.fingerprint }),/budget/);
  await runtime.action('forget',session);
  await assert.rejects(runtime.action('explainSend',{...data,confirm:preview.fingerprint}),/stale/);
});

test('three identical progress notes, a detail, optional noise, error, correction and fact at the receiver',async t => {
  const waiting = Promise.withResolvers(), end = Promise.withResolvers();
  const { runtime,store,session,model } = connectedRuntime(t,e => {
    if (e.kind==='review') waiting.resolve(e.review);
    if (e.kind==='end') end.resolve(e);
  });
  const profile = crypto.randomUUID(), run = crypto.randomUUID();
  const tool = { ...reader, input:reader.inputSchema,signature:'tool',targets:['a'],field:'clientId',eligible:true };
  runtime.bridges.set(profile,{catalog:[tool]});
  store.set('profiles',[{id:profile,approved:['tool']}]);
  store.secret('jev','jev-fixture-key');
  const texts = ['Ожидание','Ожидание','Ожидание','Ожидание · очередь 4','Всё ещё ждём','Ошибка','Нет, другой клиент','Важный факт'];
  const blocks = texts.map((text,i) => {
    const row = store.append({kind:i===6?'input':'message',session,run,mode:'work',text});
    return {role:i===6?'user':'assistant',source:row.id,event:row.id,text};
  });
  const messages = [],labels = [];
  globalThis.fetch = async (req,init) => {
    if (req instanceof Request) {messages.push(await req.json()); return response(1);}
    if (String(req).includes('/usage')) return Response.json({});
    const data = JSON.parse(init.body);
    labels.push(data);
    return Response.json({answers:Object.fromEntries(Object.keys(data.questions).map(id => [id,{choice:'noise'}])),usage:{cost_usd:0.000002}});
  };
  const packet = { session,profile,target:'a',kind:'work',model,provider:'go',blocks,input:'Дальше',attachments:[] };
  const settings = {mode:'review',enabled:true,fold:true,budget:3};
  await runtime.action('filterSave',{session,settings});
  const preview = await runtime.preview(packet);
  assert.equal(labels.length,0);
  await runtime.action('start',{...packet,confirm:preview.fingerprint});
  const approval = await waiting.promise;
  assert.equal(messages.length,0);
  assert.deepEqual(labels[0].state.items.map(row => row.text),[texts[4]]);
  const rows = approval.comparison.rows;
  assert.deepEqual(rows.filter(r => r.proposed).map(r => r.text),[texts[1],texts[2],texts[4]]);
  assert.equal(rows.filter(r => r.first).length,2);
  await runtime.action('reviewDecision',{token:approval.token,action:'apply',keep:[blocks[4].event],pin:[]});
  assert.equal((await end.promise).status,'ok');
  assert.deepEqual(messages[0].messages.map(row => row.content),['OUTSIDE-PROMPT',texts[0],...texts.slice(3),'Дальше']);
  const audit = store.list(session).find(row => row.kind==='request');
  assert.equal(audit.comparison.matches,true);
  assert.deepEqual(audit.body,messages[0]);
  assert.equal(audit.comparison.rows.filter(row => row.removed).length,2);
  assert.equal(store.costs().filter(row => row.provider==='jev').length,1);
  await runtime.action('filterSave',{session,settings:{...settings,mode:'show'}});
  const finished = Promise.withResolvers();
  runtime.emit = e => { if (e.kind==='end') finished.resolve(e); };
  await runtime.action('start',packet);
  assert.equal((await finished.promise).status,'ok');
  assert.deepEqual(messages[1],preview.body);
  store.secrets.delete('jev');
  await runtime.action('start',packet);
  while (runtime.busy) await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(messages[2],preview.body);
  assert.equal(labels.length,2);
  store.secret('jev','jev-fixture-key');
  const assess = {session,ids:[4,5,7].map(i => blocks[i].event)};
  const before = await runtime.action('assess',assess);
  const assessment = await runtime.action('assess',{...assess,confirm:before.fingerprint});
  assert.deepEqual(assessment.decisions.map(row => [row.label,row.protected]),[['noise',false],['noise',true],['noise',true]]);
  const cached = await runtime.action('assess',{...assess,confirm:before.fingerprint});
  assert.equal(cached.cached,true);
  assert.equal(labels.length,3);
  const resumed=Promise.withResolvers();
  runtime.emit=e=>{if(e.kind==='review') resumed.resolve(e.review);};
  const route={session,profile,target:'a'};
  await runtime.action('memoryScope',{...route,project:'one',version:'1',sensitive:false});
  const saved=await runtime.action('memorySave',{...route,records:[{source:'fixture',kind:'fact',text:'revoked',topic:'test',confirmed:true,pinned:false}]});
  const id=saved.records[0].id;
  const memory=await runtime.action('memoryContext',{...route,ids:[id]});
  const card={...packet,blocks:[{source:'card',cardRevision:saved.cardRevision,role:'user',text:'revoked'}]};
  assert.ok((await runtime.preview(card)).body);
  await runtime.action('filterSave',{session,settings});
  await runtime.action('start',{...packet,blocks:[...blocks,...memory]});
  const paused=await resumed.promise;
  await runtime.action('memoryRemove',{...route,id});
  await assert.rejects(runtime.preview(card),/stale/);
  await runtime.action('reviewDecision',{token:paused.token,action:'apply',keep:[],pin:[]});
  while (runtime.busy) await new Promise(resolve => setImmediate(resolve));
  assert.equal(messages.length,3);
});

test('verified project identity, stale decisions, conflicts, deletion and exact map coverage survive a P1 profile restart',async () => {
  const root = mkdtempSync(join(tmpdir(),'project-'));
  const path = join(root,'personal.sqlite');
  const route = {session:crypto.randomUUID(),profile:crypto.randomUUID(),target:'a'};
  let store = new Profile(path);
  store.set('sessions',[{...route,kind:'work'}]);
  store.set('binding:'+route.session,{...route,kind:'work'});
  let runtime = new Runtime(store,()=>{});
  const run = crypto.randomUUID();
  const identity = {projectId:'one',clientId:'a',projectVersion:'1'};
  const tree = {nodes:[{id:'P',name:'Root'},{id:'a',parentId:'P',name:'First'},{id:'b',parentId:'P',name:'Last'}]};
  const observe = (row,task=run) => {
    const plan = {...route,run:task};
    store.append({...plan,mode:'work',kind:'result',text:'mention Last'});
    return runtime.projects.observe(plan,{...identity,...row});
  };
  observe({tree});
  assert.equal((await runtime.action('map',route.session)).known,false);
  const telemetry = {executed:true,actor:'executor',accessedObjectIds:['a','a','deleted']};
  observe({telemetry});
  const map = await runtime.action('map',route.session);
  assert.deepEqual(map.ids,['a']);
  assert.equal(map.nodes.length,3);
  assert.equal(map.complete,false);
  const decision = {kind:'decision',topic:'path',text:'Use A',source:'review',confirmed:true,pinned:true};
  const save = records => runtime.action('memorySave',{...route,records});
  await assert.rejects(save([{...decision,confirmed:false}]),/confirmation/);
  await assert.rejects(save([{...decision,text:'password=foo'}]),/secret/);
  const written = await save([decision,{...decision,kind:'failedAttempt',text:'B failed'}]);
  assert.ok(written.records.every(row => row.conflict));
  const ids = written.records.map(row => row.id);
  const get = () => runtime.action('memoryContext',{...route,ids});
  const before = await get();
  assert.match(before[1].text,/B failed/);
  store.db.close();
  store = new Profile(path);
  runtime = new Runtime(store,()=>{});
  assert.equal((await runtime.action('state')).sessions.length,1);
  await assert.rejects(get(),/lost/);
  await runtime.action('memoryScope',{...route,project:'one',version:'1',sensitive:false});
  assert.deepEqual(await get(),before);
  assert.deepEqual((await runtime.action('map',route.session)).ids,['a']);
  observe({});
  assert.deepEqual(await get(),before);
  observe({tree:{nodes:[tree.nodes[0]],complete:true}});
  assert.deepEqual((await runtime.action('map',route.session)).ids,[]);
  observe({projectVersion:'2'});
  await assert.rejects(get(),/stale/);
  observe({projectId:'two',tree});
  assert.equal((await runtime.action('memoryView',route)).records.length,0);
  assert.equal((await runtime.action('map',route.session)).known,false);
  observe({tree},crypto.randomUUID());
  await runtime.action('memoryRemove',{...route,id:ids[1]});
  await assert.rejects(get(),/stale/);
  assert.doesNotMatch(JSON.stringify(store.get('records')),/B failed/);
  await runtime.action('memoryScope',{...route,project:'one',version:'1',sensitive:true});
  await assert.rejects(save([decision]),/lost/);
  observe({tree});
  observe({telemetry});
  assert.deepEqual((await runtime.action('map',route.session)).ids,['a']);
  store.db.close();
});

test('private Executor RAG copy, native search, missing source, incremental skip and rollback', {
  skip:!process.env.PERSONAL_RAG_FIXTURE,
},async t => {
  const root=mkdtempSync(join(tmpdir(),'rag-evidence-'));
  const store=new Profile(':memory:');
  const knowledge=new Knowledge(root,store);
  t.after(() => store.db.close());
  const home=process.env.PERSONAL_RAG_FIXTURE;
  const candidate=await knowledge.detect(home);
  assert.equal(candidate.candidate,true);
  const loaded=await knowledge.prepare(true);
  assert.equal(loaded.version,candidate.version);
  assert.equal((await knowledge.details()).local,true);
  const first=await knowledge.search('Luau type refinements','balanced');
  assert.equal(first.profile,'fast');
  assert.equal(first.fallback,true);
  assert.ok(first.context.length && first.trace && first.stages.length);
  assert.doesNotMatch(first.context,/file:\/\/|\/workspace/);
  const refreshed=await knowledge.update({sources:['luau-site-git','potassium']});
  assert.notEqual(refreshed.version,loaded.version);
  assert.equal(refreshed.documents,loaded.documents);
  assert.equal(knowledge.job.log[0].skipped,25);
  assert.ok(knowledge.job.log[1].error);
  const copies=()=>readdirSync(root).filter(name=>name.startsWith('knowledge-')).sort();
  const before=copies();
  assert.equal(before.length,2);
  assert.ok(before.every(name=>!readdirSync(join(root,name)).some(file=>file.startsWith('checkpoint'))));
  await assert.rejects(knowledge.update({sources:['potassium']}),/empty/);
  assert.deepEqual(copies(),before);
  knowledge.notify=event=>{ if (event.job.status==='running' && event.job.source) knowledge.cancel(); };
  await assert.rejects(knowledge.update({sources:['luau-site-git']}));
  assert.equal(knowledge.job.status,'cancel');
  assert.deepEqual(copies(),before);
  assert.equal((await knowledge.details()).version,refreshed.version);
  assert.equal(knowledge.rollback().version,loaded.version);
  assert.equal((await knowledge.exportTo(join(root,'copy.db'))).documents,loaded.documents);
  assert.equal((await knowledge.search('Luau type refinements')).results.length,first.results.length);
  knowledge.notify=()=>{};
  const separate=mkdtempSync(join(tmpdir(),'rag-cache-'));
  const restored=new Profile(':memory:');
  t.after(() => restored.db.close());
  const cache=new Knowledge(separate,restored);
  await cache.detect(home);
  const local=await cache.prepare(false,{cached:true});
  assert.ok(local.documents>0);
  assert.ok(local.sources.every(row=>row.source.startsWith('cache-')));
});

test('public reference snapshot restores independently of source caches and exposes primary claim evidence', {
  skip:!process.env.PERSONAL_RAG_FIXTURE || !process.env.PERSONAL_RAG_SNAPSHOT,
},async t => {
  const root=mkdtempSync(join(tmpdir(),'rag-snapshot-'));
  const store=new Profile(':memory:');
  const knowledge=new Knowledge(root,store);
  t.after(() => store.db.close());
  await knowledge.detect(process.env.PERSONAL_RAG_FIXTURE);
  const detected=await knowledge.detect(undefined,process.env.PERSONAL_RAG_SNAPSHOT);
  assert.equal(detected.snapshot,true);
  const restored=await knowledge.prepare(true);
  assert.equal(restored.version,detected.version);
  assert.ok(restored.sources.some(row=>row.source==='roblox-yaml' && row.entities>0));
  const result=await knowledge.search('TweenService:Create','maximum');
  assert.equal(result.fallback,true);
  assert.equal(result.profile,'fast');
  assert.ok(result.results.some(row=>row.evidence?.includes('raw.githubusercontent.com/Roblox/creator-docs')));
  assert.ok(result.trace);
  assert.doesNotMatch(JSON.stringify(result),/file:\/\/\/workspace|\.oc-dev/);
});

import { copyFileSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';

test('local card queue uses only the approved loopback, sequential stages and cached verification', {
  skip:!process.env.PERSONAL_RAG_FIXTURE,
},async t => {
  const root=mkdtempSync(join(tmpdir(),'rag-model-'));
  const home=join(root,'local');
  const source=process.env.PERSONAL_RAG_FIXTURE;
  mkdirSync(join(home,'config'),{recursive:true});
  for (const file of readdirSync(join(source,'config'))) {
    if (file.endsWith('.json') && file!=='llm.json') copyFileSync(join(source,'config',file),join(home,'config',file));
  }
  for (const name of ['src','.venv']) symlinkSync(join(source,name),join(home,name),process.platform==='win32'?'junction':'dir');
  const calls=[];
  const server=createServer(async (req,res)=>{
    if (req.url==='/health') return res.writeHead(200).end('{}');
    let body='';
    for await (const chunk of req) body+=chunk;
    const parsed=JSON.parse(body);
    calls.push({path:req.url,model:parsed.model,tools:parsed.tools,auth:Boolean(req.headers.authorization),system:parsed.messages[0].content});
    const content=JSON.stringify({claims:[],results:[],synonyms:[],task_intents:[],purpose:'Example'});
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({choices:[{message:{content}}]}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const store=new Profile(':memory:');
  t.after(()=>{server.close();store.db.close();});
  const base='http://127.0.0.1:'+server.address().port;
  const local={model:'local-test',base_url:base+'/v1'};
  const tasks=Object.fromEntries(['extractor','verifier','synthesizer'].map(stage=>[stage,{
    provider:'local',system:stage,base_url:base+'/other',headers:{Authorization:'synthetic'},extra_body:{tools:['unexpected']},
  }]));
  writeFileSync(join(home,'config','llm.json'),JSON.stringify({tasks,providers:{local}}));
  const knowledge=new Knowledge(root,store);
  await knowledge.detect(home,join(source,'data','executor-rag.db'));
  const initial=await knowledge.prepare(true);
  const {queue}=await knowledge.details();
  assert.equal(queue.healthy,true);
  assert.ok(queue.bytes>0);
  await knowledge.update({enrich:true,model:local.model,version:initial.version});
  assert.equal(calls.length,3*initial.candidates.length);
  assert.deepEqual([...new Set(calls.map(row=>row.system))],queue.prompts.map(row=>row.system));
  assert.ok(calls.every(row=>row.model===local.model && !row.tools && !row.auth && row.path==='/v1/chat/completions'));
});
