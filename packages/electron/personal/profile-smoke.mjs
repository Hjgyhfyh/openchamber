import { app } from 'electron';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root=process.env.PERSONAL_TEST_ROOT;
const previous=process.env.PERSONAL_BASELINE;
assert.ok(root && previous);
const seed=process.argv.includes('--seed');
app.setPath('appData',root);
app.setPath('sessionData',root);
const model='deepseek-fixture';
const marker='P1 saved conversation';
let calls=0;
globalThis.fetch=async input=>{
  const url=new URL(input instanceof Request?input.url:input);
  if (url.pathname.endsWith('/models')) return Response.json({data:[{id:model}]});
  if (url.pathname.endsWith('/usage')) return Response.json({});
  if (!seed || !url.pathname.endsWith('/chat/completions')) throw new Error('Unexpected request');
  calls++;
  const data=['P1 response',''].map((text,index) => 'data: '+JSON.stringify({
    id:'sample',model,created:1,object:'chat.completion.chunk',choices:[{index:0,delta:{content:text},finish_reason:index?'stop':null}],
  })+'\n\n').join('')+'data: [DONE]\n\n';
  return new Response(data,{headers:{'content-type':'text/event-stream'}});
};

async function exercise(page) {
  const run=script=>page.executeJavaScript(script);
  const act=async (name,data)=>{
    const reply=await run('personal.action('+JSON.stringify(name)+','+JSON.stringify(data)+')');
    assert.ok(!reply.error,name+' '+reply.error);
    return reply.value;
  };
  if (seed) {
    await act('provider',{provider:'go',key:'test-profile-only'});
    const state=await act('state');
    await act('prompts',{...state.prompts,main:'P1 rule',review:false});
    const session=randomUUID();
    await act('start',{kind:'chat',provider:'go',model,session,input:marker,target:'',attachments:[],blocks:[]});
    while ((await act('state')).active.length) await delay(50);
    await run("localStorage.setItem('roblox.input."+session+"',JSON.stringify('retained draft'))");
    page.session.flushStorageData();
  } else {
    await act('provider',{provider:'go',key:'test-profile-only'});
  }
  const state=await act('state');
  assert.equal(state.prompts.main,'P1 rule');
  assert.equal(state.sessions.length,1);
  const session=state.sessions[0].session;
  const rows=await act('history',session);
  assert.deepEqual(rows.filter(e=>e.text).map(e=>e.text),[marker,'P1 response']);
  assert.equal(state.costs.length,1);
  assert.equal(calls,seed?1:0);
  assert.equal(await run("JSON.parse(localStorage.getItem('roblox.input."+session+"'))"),'retained draft');
  if (!seed) {
    assert.equal(rows.some(e=>e.body),false);
    assert.deepEqual(state.explaining,[]);
    assert.equal((await act('filterPrefs',session)).enabled,false);
    assert.equal(state.prompts.analysisEnabled,true);
  }
  console.log(seed?'Created an isolated P1 profile.':'P2 reopened the P1 session, message, draft, cost and rule without replay.');
}

const fail=error=>{console.error(error);app.exit(1);};
setTimeout(()=>fail(new Error('Profile deadline exceeded')),35000).unref();
app.once('browser-window-created',(_,win)=>{
  win.webContents.once('did-finish-load',()=>exercise(win.webContents).then(()=>app.quit(),fail));
});
await import(seed?pathToFileURL(join(previous,'main.js')).href:new URL('./build/app/main.js',import.meta.url).href);
