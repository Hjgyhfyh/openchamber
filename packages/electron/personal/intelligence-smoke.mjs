import { app } from 'electron';
import { createServer } from 'node:http';
import { mkdtempSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const profile=mkdtempSync(join(tmpdir(),'openchamber-test-'));
app.setPath('appData',profile);
app.setPath('sessionData',profile);
const nativeFetch=globalThis.fetch;
const tree={complete:true,nodes:[{id:'p',name:'Workspace'},{id:'a',name:'Platform',parentId:'p'},{id:'b',name:'Water',parentId:'p'}]};
const tool={name:'projectInfo',description:'Read the project',annotations:{readOnlyHint:true},
  inputSchema:{type:'object',properties:{clientId:{type:'string',enum:['a','b']}}}};
let calls=0;
const server=createServer(async (req,res) => {
  if (req.method!=='POST') return res.writeHead(405).end();
  let payload='';
  for await (const chunk of req) payload+=chunk;
  const {id,method,params}=JSON.parse(payload);
  if (id===undefined) return res.writeHead(202).end();
  let result;
  if (method==='initialize') result={protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'Demo',version:'1'}};
  if (method==='tools/list') result={tools:[tool]};
  if (method==='tools/call') {
    assert.equal(params.arguments.clientId,'a');
    calls++;
    result={content:[{type:'text',text:'Studio A'}],structuredContent:{
      projectId:'Studio A',clientId:'a',projectVersion:'1',tree,telemetry:{executed:true,actor:'executor',accessedObjectIds:['a','a']},
    }};
  }
  res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,result}));
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const requests=[],analyses=[],classified=[];
let hold=false;
const model='deepseek-fixture';
const answer=(text,index) => {
  const deltas=[{content:text}];
  if (index) deltas.push({tool_calls:[{index:0,id:'call-'+index,type:'function',function:{name:tool.name,arguments:'{"clientId":"a"}'}}]});
  const payload=[...deltas,{}].map((delta,i) => 'data: '+JSON.stringify({
    id:'response',model,created:1,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason:i<deltas.length?null:index?'tool_calls':'stop'}],
    usage:i===deltas.length?{prompt_tokens:120,completion_tokens:12,total_tokens:132}:undefined,
  })+'\n\n').join('')+'data: [DONE]\n\n';
  return new Response(payload,{headers:{'content-type':'text/event-stream'}});
};
globalThis.fetch=async (input,init) => {
  const url=new URL(input instanceof Request ? input.url : input);
  if (url.hostname==='127.0.0.1') return nativeFetch(input,init);
  if (url.pathname.endsWith('/models')) return Response.json({data:[{id:model}]});
  if (url.pathname.endsWith('/usage')) return Response.json({usage:{weekly:{percent:42,resetsAt:'2030-01-01T10:00:00Z'}}});
  if (url.hostname.includes('typesafe')) {
    const body=JSON.parse(init.body);
    classified.push(body);
    return Response.json({answers:Object.fromEntries(Object.keys(body.questions).map(id => [id,{choice:'noise'}])),usage:{cost_usd:0.000002}});
  }
  if (url.pathname.endsWith('/chat/completions')) {
    const body=await input.json();
    if (!body.tools?.length) {
      analyses.push(body);
      if (hold) await delay(12000,undefined,{signal:input.signal});
      const ref=body.messages.at(-1).content.match(/\[#\d+\]/)?.[0] ?? '';
      return answer('Цель не указана. '+ref+'\nМост вернул дерево. '+ref+'\nПроверка не подтверждена. '+ref);
    }
    requests.push(body);
    const step=requests.length;
    return step<=3 ? answer('Ожидание',step) : answer('Получен ответ Studio A.');
  }
  throw new Error('unexpected network request');
};

async function exercise(win) {
  win.setSize(1440,960);
  const page=win.webContents;
  const run=script => page.executeJavaScript(script);
  const wait=async condition => {
    const deadline=Date.now()+14000;
    while (!await run('Boolean('+condition+')')) {
      if (Date.now()>deadline) throw new Error('Timed out: '+condition+' '+(await run('document.body.innerText')).slice(-700));
      await delay(50);
    }
  };
  const click=async (text,scope='document') => {
    const query='Array.from('+scope+'.querySelectorAll("button")).find(b=>b.textContent.trim()==='+JSON.stringify(text)+')';
    await wait(query);
    await run(query+'.click()');
  };
  const shot=async name => {
    if (!process.env.PERSONAL_SHOTS) return;
    await delay(300);
    writeFileSync(join(process.env.PERSONAL_SHOTS,name+'.png'),(await page.capturePage()).toPNG());
  };
  const act=async (name,data) => {
    const reply=await run('personal.action('+JSON.stringify(name)+','+JSON.stringify(data)+')');
    assert.ok(!reply.error,name+' '+reply.error);
    return reply.value;
  };
  await wait("document.querySelector('dialog[open]')");
  await run("document.querySelector('dialog footer button').click()");
  await wait("!document.querySelector('dialog')");
  await act('provider',{provider:'go',key:'test-go-only'});
  await act('provider',{provider:'jev',key:'test-jev-only'});
  const id=await act('profile',{name:'Roblox Studio',url:'http://127.0.0.1:'+server.address().port+'/mcp',sse:false});
  const state=await act('state');
  await act('configure',{profile:id,approved:[state.profiles[0].catalog[0].signature]});
  await act('prompts',{...state.prompts,main:'OUTSIDE-RULE',comment:true,review:true});
  const session=await run("JSON.parse(localStorage.getItem('roblox.session')).session");
  await act('filterSave',{session,settings:{enabled:true,mode:'review',budget:5,fold:true}});
  if (process.env.PERSONAL_RAG_FIXTURE) {
    const info=await act('detect');
    assert.equal(info.service,true);
    await run("localStorage.setItem('roblox.ragOptions',JSON.stringify({["+JSON.stringify(session)+"]:{mode:'auto',profile:'balanced'}}))");
  }
  await run("localStorage.setItem('roblox.right','520')");
  const reloaded=new Promise(resolve => page.once('did-finish-load',resolve));
  page.reload(); await reloaded;
  await click('Roblox Studio');
  await wait("document.querySelector('select[aria-label=\"Клиент\"]')");
  await run("(()=>{const e=document.querySelector('select[aria-label=\"Клиент\"]');e.value='a';e.dispatchEvent(new Event('change',{bubbles:true}))})()");
  await run("document.querySelector('.cm-content').focus()");
  await page.insertText('Luau type refinements · OUTSIDE-TASK');
  await wait("document.querySelector('.cm-content').textContent.includes('TASK')");
  await delay(200);
  await run("document.querySelector('button[aria-label=\"Отправить\"]').click()");
  await wait("document.querySelector('dialog section pre')");
  await click('Запрос целиком');
  let preview=await run("JSON.parse(document.querySelector('dialog pre').textContent)");
  if (process.env.PERSONAL_RAG_FIXTURE) {
    assert.equal(preview.messages.filter(row => row.content.includes('[Executor RAG')).length,1);
    assert.doesNotMatch(JSON.stringify(preview),/file:\/\/|\/workspace/);
    await run("document.querySelector('dialog header button').click()");
    await wait("!document.querySelector('dialog')");
    await run("document.querySelector('.cm-content').focus()");
    await page.insertText(' updated');
    await wait("document.querySelector('.cm-content').textContent.includes('updated')");
    await delay(200);
    assert.equal(await run("Array.from(document.querySelectorAll('button')).some(e=>e.textContent.startsWith('Executor RAG · '))"),false,'Previous RAG attachment survived editing');
    await click('Что увидит модель');
    await wait("document.querySelector('dialog section pre')");
    await click('Запрос целиком');
    preview=await run("JSON.parse(document.querySelector('dialog pre').textContent)");
    assert.equal(preview.messages.filter(row => row.content.includes('[Executor RAG')).length,1);
  }
  assert.equal(requests.length,0);
  await click('Отправить',"document.querySelector('dialog')");
  await wait("document.querySelector('.comparison')");
  assert.deepEqual(requests[0],preview);
  assert.equal(requests.length,1);
  assert.equal(calls,1);
  await click('Вернуть',"document.querySelector('.comparison')");
  await click('Применить и продолжить');
  await wait("document.querySelector('.comparison')?.textContent.includes('Восстановлено') && document.querySelectorAll('.comparison .compare-row').length >= 2");
  assert.equal(requests.length,2);
  assert.equal(calls,2);
  await click('Вернуть',"document.querySelector('.comparison')");
  await click('Применить и продолжить');
  await wait("document.querySelector('.comparison')?.textContent.includes('Правило приложения')");
  assert.equal(requests.length,3);
  assert.equal(calls,3);
  await run("document.querySelector('.thread').scrollTop=document.querySelector('.thread').scrollHeight");
  await shot('review');
  await click('Вернуть',"document.querySelector('.comparison')");
  await click('Применить и продолжить');
  await wait("document.body.innerText.includes('Получен ответ Studio A.')");
  assert.equal(calls,3);
  assert.equal(requests.length,4);
  assert.equal(requests[3].messages.filter(row => row.content==='Ожидание').length,3);
  assert.equal(requests[3].messages.filter(row => row.role==='tool').length,3);
  assert.equal(classified.length,2);
  assert.doesNotMatch(JSON.stringify(classified),/OUTSIDE|Studio A/);
  const checked=await act('state');
  assert.equal(checked.costs.filter(row => row.provider==='jev').length,2);
  assert.equal(checked.quota.windows.weekly.usedPercent,42);
  await click('Карта');
  await wait("document.querySelector('.project-tree')?.textContent.includes('1 из 3')");
  await run("document.querySelector('.project-tree button').click()");
  await wait("document.querySelector('[data-touched=true]')?.textContent.includes('Platform')");
  const colors=await run("Array.from(document.querySelectorAll('.project-tree button'),e=>getComputedStyle(e).color)");
  assert.equal(colors[0],colors[2]);
  assert.notEqual(colors[1],colors[0],'The touched leaf has the same color as its unvisited parent');
  const [red,green,blue]=colors[1].match(/\d+/g).map(Number);
  assert.ok(green>red && green>blue);
  await shot('map');
  await click('Почему DeepSeek ошибся?',"document.querySelector('.thread article:last-of-type')");
  await wait("document.querySelector('.diagnostic')");
  await run("document.querySelector('.diagnostic').scrollIntoView({block:'start'})");
  await shot('why');
  if (process.env.PERSONAL_RAG_FIXTURE) {
    await run("document.querySelectorAll('.diagnostic input')[1].click()");
    assert.ok(await run("document.querySelectorAll('.diagnostic input')[1].checked"));
  }
  await click('Что увидит модель',"document.querySelector('.diagnostic')");
  await wait("document.querySelector('.analysis')");
  assert.equal(analyses.length,0);
  await click('Отправить на разбор');
  await wait("document.querySelector('.analysis')?.textContent.includes('Проверка не подтверждена')");
  assert.equal(analyses.length,1);
  assert.match(JSON.stringify(analyses[0]),/OUTSIDE-TASK/);
  assert.doesNotMatch(JSON.stringify(analyses[0]),/OUTSIDE-RULE/);
  if (process.env.PERSONAL_RAG_FIXTURE) assert.match(JSON.stringify(analyses[0]),/Executor RAG/);
  assert.equal(calls,3);
  assert.equal(classified.length,2);
  await click('Закрыть',"document.querySelector('.analysis')");
  await click('Закрыть',"document.querySelector('.diagnostic')");
  await wait("!document.querySelector('.analysis')");
  await wait("document.querySelector('.trace-track')");
  await run("document.querySelector('.log input[aria-label^=\"Выделить\"]')?.focus()");
  const history=await act('history',session);
  const row=history.find(e=>e.kind==='result');
  await run("Array.from(document.querySelectorAll('.log input')).find(e=>e.ariaLabel.endsWith('#"+row.seq+"')).click()");
  await run("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Объяснить выделенное')).click()");
  await wait("document.querySelector('.analysis')");
  assert.equal(analyses.length,1);
  await click('Отправить на разбор');
  await wait("document.querySelector('.analysis')?.textContent.includes('Проверка не подтверждена')");
  assert.equal(analyses.length,2);
  assert.doesNotMatch(JSON.stringify(analyses[1]),/OUTSIDE|executor_rag_context|Executor RAG/);
  assert.match(JSON.stringify(analyses[1]),/Studio A/);
  assert.equal(calls,3);
  await shot('analysis');
  await click('В беседу · Сводка');
  await wait("document.querySelector('[aria-label=\"Найти модель\"]')");
  await run("document.querySelector('.cm-content').focus()");
  await page.insertText('Обсудим');
  await delay(300);
  await click('Что увидит модель');
  await wait("document.querySelector('dialog section pre')");
  await click('Запрос целиком');
  const chat=await run("JSON.parse(document.querySelector('dialog pre').textContent)");
  assert.equal(chat.tools?.length ?? 0,0);
  assert.equal(chat.messages.length,2);
  assert.match(chat.messages[0].content,/Проверка не подтверждена/);
  assert.doesNotMatch(JSON.stringify(chat),/OUTSIDE|executor_rag_context/);
  await run("document.querySelector('dialog header button').click()");
  await wait("!document.querySelector('dialog')");
  await click('Последняя рабочая сессия');
  await wait("Array.from(document.querySelectorAll('details label')).some(e=>e.textContent.includes('Проверка не подтверждена'))");
  await run("Array.from(document.querySelectorAll('details label')).find(e=>e.textContent.includes('Проверка не подтверждена')).querySelector('input').click()");
  await click('Исполнитель');
  await click('Удалить снимки запросов и ответы MCP из памяти');
  await delay(200);
  await click('Беседа');
  await wait("document.querySelector('.cm-content').textContent.includes('Обсудим')");
  await click('Что увидит модель');
  await wait("document.querySelector('dialog section pre')");
  await click('Запрос целиком');
  assert.doesNotMatch(await run("document.querySelector('dialog pre').textContent"),/Проверка не подтверждена/);
  await run("document.querySelector('dialog header button').click()");
  await click('Исполнитель');
  const nav="document.querySelector('.mcp-panel nav')";
  await click('Сейчас',nav);
  const mark=history.find(e=>e.kind==='input' && e.mode==='work');
  await wait("Array.from(document.querySelectorAll('.log input')).some(e=>e.ariaLabel.endsWith('#"+mark.seq+"'))");
  await run("Array.from(document.querySelectorAll('.log input')).find(e=>e.ariaLabel.endsWith('#"+mark.seq+"')).click()");
  await run("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Объяснить выделенное')).click()");
  hold=true;
  await click('Отправить на разбор');
  await delay(250);
  await click('Контекст',nav);
  await click('Сейчас',nav);
  await click('Остановить', "document.querySelector('.mcp-panel')");
  await delay(300);
  assert.deepEqual((await act('state')).explaining,[]);
  console.log('Passed preview, worker, three HTTP MCP calls, JEV restore, coverage, replay, isolated explanation, chat transfer, forgetting and cancellation. Private service:',Boolean(process.env.PERSONAL_RAG_FIXTURE));
}
const fail=error => { console.error(error); app.exit(1); };
setTimeout(()=>fail(new Error('Deadline exceeded')),65000).unref();
app.once('browser-window-created',(_,win) => {
  win.webContents.once('did-finish-load',() => exercise(win).then(()=>{server.close();app.exit(0);},fail));
});
await import(new URL('./build/app/main.js',import.meta.url).href);
