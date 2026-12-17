import { isString } from '../lib/shared/object-guards.ts';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { detailsForResults, dbPath, readConfig, copyDatabase, inventory, localModels, localQueue, readTrace, serviceRequest, publicSource, loopback } from './indexDetails.mjs';
import { digest, checkPolicy, errorCode, fail } from './boundary.mjs';

const exists = file => access(file).then(() => true, () => false);
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const configPath = home => join(home, 'config', 'executor-rag.json');

export function inspectDatabase(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') fail('database');
    if (db.prepare("SELECT value FROM meta WHERE key='schema_version'").get()?.value !== '1') fail('database');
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

function invocation(command) {
  if (command==='templates') return [
    'from executor_rag import enrichment_v2 as job, db',
    'entity={key:"{"+key+"}" for key in ["id","canonical_name","kind","ecosystem","library","signature","description"]}',
    'calls=[("extractor",job._extract_prompt(entity,"{evidence}")),("verifier",job._verify_prompt(["{claims}"],"{evidence}")),("synthesizer",job._synth_prompt(entity,["{accepted_claims}"],{"source":"{search_aids}"}))]',
    'con=db.connect(os.environ["EXECUTOR_RAG_DB"],readonly=True)',
    'items=[job._evidence(con,db.active_version(con),key) for key in sys.argv[2:]]',
    'size=sum(len(m["content"].encode("utf-8")) for ent,_,_,proof in items for m in job._extract_prompt(ent,proof))',
    'print(json.dumps({"bytes":size,"prompts":[{"stage":name,"system":rows[0]["content"],"blocks":rows[1]["content"]} for name,rows in calls]}))',
    'con.close()',
  ];
  if (command==='prepare-cards') return [
    'from executor_rag import db',
    'con=db.connect(os.environ["EXECUTOR_RAG_DB"])',
    'old=db.active_version(con)',
    'new=db.new_version_id()',
    'db.create_version(con,new,old,label="enriched")',
    'db.clone_version(con,old,new)',
    'db.set_active_version(con,new)',
    'con.commit()',
    'con.close()',
    'print(json.dumps({"version":new}))',
  ];
  return [
    ...(command==='update' ? [
      'from executor_rag.ingest import pipeline',
      'save_raw=pipeline.save_raw',
      'pipeline.save_raw=lambda root,eco,doc,content,suffix: save_raw(root,eco,doc.replace(":","_"),content,suffix)',
    ] : []),
    'runpy.run_module("executor_rag.cli",run_name="__main__")',
  ];
}

async function cli(home, data, args, signal) {
  checkPolicy();
  if (!await exists(interpreter(home))) fail('python');
  const program = [
    'import json,sys,runpy,os',
    'sys.path.insert(0, os.path.join(os.getcwd(),"src"))',
    'sys.argv=["executor-rag",*json.loads(sys.stdin.buffer.read())]',
    ...invocation(args[0]),
  ].join(';');
  const env = Object.fromEntries(['SYSTEMROOT','WINDIR','TEMP','TMP','PATH','HOME','USERPROFILE','LANG']
    .filter(key => process.env[key]).map(key => [key, process.env[key]]));
  return new Promise((resolveResult, reject) => {
    const child = spawn(interpreter(home), ['-I', '-X', 'utf8', '-c', program], {
      cwd: home, signal, windowsHide: true, timeout: ['update','enrich','embed'].includes(args[0]) ? 1800000 : 60000,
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
      if (args[0]==='embed') {resolveResult({});return;}
      try { resolveResult(JSON.parse(text)); } catch (error) { reject(error); }
    });
  });
}

export class Knowledge {
  operation = new AbortController();
  constructor(root, store, notify=()=>{}) {
    this.notify = notify;
    this.job = {status:'idle',log:[]};
    this.root = root;
    this.store = store;
    this.connection = store.get('knowledge', null);
  }

  change() {
    this.cancel();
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
    checkPolicy();
    const saved = this.connection?.data ? this.connection : this.store.get('knowledgeCopy');
    const signal = this.change();
    this.candidate = undefined;
    const homes = [selected, process.env.EXECUTOR_RAG_HOME, join(homedir(),'Projects','executor-rag')].filter(Boolean);
    const home = homes[0];
    const config = await json(configPath(home)).catch(() => ({}));
    const port = Number(process.env.EXECUTOR_RAG_SERVICE_PORT || config.service?.port || 9935);
    if (!Number.isInteger(port) || port<1 || port>65535) fail('url');
    const url = 'http://127.0.0.1:' + port;
    if (signal.aborted) fail('cancel');
    if (!selected && !database) {
      const health = await fetch(url + '/health', { signal: AbortSignal.any([signal, AbortSignal.timeout(1600)]), redirect: 'error' })
        .then(res => res.ok && res.json()).catch(() => null);
      if (signal.aborted) fail('cancel');
      if (health?.ok && health.active_version && health.version) {
        this.connection = {url,version:health.active_version};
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

  async stage(home,materials) {
    const data = await mkdtemp(join(this.root, 'knowledge-'));
    try {
      await mkdir(join(data,'config'));
      await mkdir(join(data,'data'));
      await this.configure(home,data,materials);
      return data;
    } catch (error) {
      await rm(data,{recursive:true,force:true});
      throw error;
    }
  }

  async prepare(restore, materials) {
    if (!this.home) fail('python');
    if (this.task) fail('busy');
    const home = this.home;
    const source = this.candidate;
    if (restore && !source) fail('database');
    checkPolicy();
    const saved=this.store.get('knowledgeCopy');
    const signal = this.change();
    if (saved?.data && saved.home===home) this.connection=saved;
    const task = this.operation;
    this.task=task;
    let data;
    try {
      data=await this.stage(home,materials);
      await this.populate(home,data,restore && source,materials,signal);
      if (signal.aborted) fail('cancel');
      const info=this.activate(home,data);
      if (!restore) this.progress('done');
      return info;
    } catch (error) {
      if (data && this.connection?.data!==data) await rm(data,{recursive:true,force:true});
      if (saved && this.connection===saved) this.store.set('knowledge',saved);
      if (this.job?.status==='running' || this.job?.status==='pausing') this.progress(signal.aborted?'cancel':'failed');
      throw error;
    } finally { this.task=undefined; }
  }

  async populate(home,data,source,materials,signal) {
    const path = dbPath(data);
    if (signal.aborted) fail('cancel');
    if (source) await copyDatabase(source,path);
    else {
      const current=this.store.get('knowledgeCopy');
      if (current?.home===home && await exists(dbPath(current.data))) await copyDatabase(dbPath(current.data),path);
      const inputs=await readConfig(data,'sources');
      const available=inputs.sources.filter(row=>row.enabled!==false && (materials?.cached ? row.id.startsWith('cache-') :
        materials ? row.id==='personal' : !row.id.startsWith('cache-'))).sort((a,b) =>
        Number(b.discovery?.kind==='local_glob')-Number(a.discovery?.kind==='local_glob'));
      const ready=[];
      for (const row of available) if (row.discovery?.kind!=='local_glob' || await exists(row.discovery.root)) ready.push(row.id);
      if (!ready.length) fail('empty');
      this.job={total:ready.length,log:[],done:0};
      this.progress('running');
      await this.processSources({home},data,ready,{},signal);
    }
  }

  async configure(home,data,materials) {
    for (const name of await readdir(join(home,'config'))) {
      if (!/^[\w-]+\.json$/.test(name)) continue;
      let value = await json(join(home,'config',name));
      if (name === 'executor-rag.json') {
        value = { ...value, db_path: 'data/executor-rag.db', raw_dir: 'data/raw', log_dir: 'data/logs',
          runtime_dir: 'data/runtime', snapshot_dir: 'data/snapshots', benchmark_dir: 'data/benchmarks' };
      }
      if (name === 'profiles.json' && (value.profiles?.fast?.use_dense !== false || value.profiles?.fast?.use_rerank !== false)) fail('format');
      if (name === 'sources.json' && materials?.cached) {
        const original=await readConfig(home,'executor-rag');
        const raw=resolve(home,original.raw_dir || 'data/raw');
        for (const ecosystem of ['potassium','luau','roblox','opencode']) {
          const root=join(raw,ecosystem);
          if (!await exists(root)) continue;
          const html=ecosystem==='potassium';
          value.sources.push({id:'cache-'+ecosystem,ecosystem,name:'Cache',authority:'third_party',enabled:true,
            type:html?'potassium_html':'markdown',discovery:{kind:'local_glob',root,max_pages:5000,
              patterns:html?['**/*.html']:['**/*.md','**/*.mdx','**/*.txt']}});
        }
      } else if (name === 'sources.json' && materials) {
        value.sources = [...value.sources.filter(row => row.id!=='personal'),{ id: 'personal', ecosystem: 'roblox', authority: 'third_party', type: 'markdown', name: 'Local',
          enabled: true, discovery: { kind: 'local_glob', root: materials, patterns: ['**/*.md','**/*.mdx','**/*.txt'] } }];
      }
      if (name === 'llm.json') value = {};
      if (name==='executor-rag.json') {
        for (const role of ['embedding','reranker','local_llm']) if (value[role]) value[role].auto_start=false;
      }
      if (name==='sources.json') for (const source of value.sources) {
        if (source.discovery?.kind==='local_glob') source.discovery.root=resolve(home,source.discovery.root);
      }
      await writeFile(join(data, 'config', name), JSON.stringify(value), { mode: 0o600 });
    }
  }

  activate(home,data) {
    const info = inspectDatabase(dbPath(data));
    const details = inventory(data,info.version);
    const previous = this.store.get('knowledgeCopy');
    const connection = {home,data,version:info.version};
    this.store.db.exec('BEGIN IMMEDIATE');
    try {
      if (previous?.data && previous.data!==data) this.store.set('previousIndex',previous);
      this.store.set('knowledgeCopy',connection);
      this.store.set('knowledge',connection);
      this.store.db.exec('COMMIT');
    } catch (error) { this.store.db.exec('ROLLBACK'); throw error; }
    this.operation.abort();
    this.operation=new AbortController();
    this.connection=connection;
    return {...info,...details};
  }

  rollback() {
    if (this.task) fail('busy');
    const previous=this.store.get('previousIndex');
    if (!previous?.data) fail('database');
    return this.activate(previous.home,previous.data);
  }

  async exportTo(file) {
    if (!this.connection?.data || await exists(file)) fail('database');
    await copyDatabase(dbPath(this.connection.data),file);
    return inspectDatabase(file);
  }

  async prompts(ids=[]) {
    const {home,data}=this.connection ?? {};
    if (!home || !data) return {};
    const {signal}=this.operation;
    const queue=await localQueue(home,signal).catch(() => undefined);
    if (!queue) return {};
    const preview=await cli(home,data,['templates',...ids],signal).catch(() => undefined);
    if (!preview) return {};
    return this.store.clean({queue:{model:queue.model,healthy:queue.healthy,...preview}});
  }

  async details() {
    const {url,version,data} = this.connection ?? {};
    const {signal} = this.operation;
    const base = {version,job:this.job,rollback:Boolean(this.store.get('previousIndex'))};
    if (url) {
      const status = await serviceRequest(url,'/v1/status',signal);
      if (status.active_version!==version) fail('database');
      return { ...base,service:true,documents:status.stats?.documents,cards:status.stats?.cards,
        models:{embedding:{healthy:status.models?.embedding?.healthy===true},reranker:{healthy:status.models?.reranker?.healthy===true}},
        contradictions:status.open_contradictions,cache:status.cache };
    }
    if (!data) return base;
    const info = inspectDatabase(dbPath(data));
    if (info.version!==version) fail('database');
    const stats = inventory(data,version);
    const {sources} = await readConfig(data,'sources');
    const models = await localModels(data,version,signal);
    const {queue} = await this.prompts(stats.candidates.map(item=>item.id));
    signal.throwIfAborted();
    return this.store.clean({...base,...info,...stats,models,local:true,available:sources.filter(row => row.enabled!==false).map(row => row.id),
      queue});
  }

  progress(status) {
    this.job={...this.job,status};
    this.notify({kind:'knowledge',job:this.job});
  }
  pause() { if (this.task) this.progress('pausing'); }
  resume() { if (this.task) { this.progress('running'); this.wake?.(); } }
  cancel() { this.task?.abort(); this.wake?.(); }

  async processSources(connection,data,list,input,signal) {
    const {home}=connection;
    const scratch=join(data,'checkpoint');
    await mkdir(scratch);
    const checkpoint=join(scratch,'backup.db');
    let completed=0;
    for (const id of list) {
      signal.throwIfAborted();
      if (this.job.status==='pausing') {
        this.progress('paused');
        await new Promise(resolve => {this.wake=resolve;});
        this.wake=undefined;
      }
      signal.throwIfAborted();
      this.job.source=id;
      this.progress('running');
      const backup=await exists(dbPath(data));
      if (backup) await copyDatabase(dbPath(data),checkpoint);
      try {
        let stats;
        if (input?.enrich) {
          const queue = await localQueue(home,signal);
          const ids = inventory(data,connection.version).candidates.map(row => row.id);
          if (!queue?.healthy || !ids.length || input.model!==queue.model || input.version!==connection.version) fail('model');
          await writeFile(join(data,'config','llm.json'),JSON.stringify(queue.config),{mode:0o600});
          await cli(home,data,['prepare-cards'],signal);
          const args=['enrich','--json','--in-place','--workers','1','--scope','all',...ids.flatMap(id=>['--entity',id])];
          const checked=await cli(home,data,[...args,'--stages','extract,verify','--dry-run','--run-id',crypto.randomUUID()],signal);
          if (checked.failed) fail('model');
          const enriched=await cli(home,data,[...args,'--stages','synthesize,verify','--run-id',crypto.randomUUID()],signal);
          stats={fetched:enriched.done,failed:enriched.failed};
        } else if (input?.embed) {
          const models=await localModels(data,connection.version,signal);
          if (!models.embedding.healthy) fail('model');
          await cli(home,data,['embed'],signal);
          stats={fetched:1};
        } else {
          const result=await cli(home,data,['update','--no-embed','--source',id],signal);
          const row=result.sources?.[id];
          if (!row || row.error || !row.discovered || row.failed && !row.skipped && !row.fetched) fail('offline');
          stats={fetched:row.fetched,skipped:row.skipped,failed:row.failed,deleted:row.deleted};
        }
        this.job.log.push({id,...stats});
        completed+=stats.fetched || stats.skipped || 0;
      } catch (error) {
        signal.throwIfAborted();
        if (backup) await copyDatabase(checkpoint,dbPath(data));
        else for (const suffix of ['', '-wal', '-shm']) await rm(dbPath(data)+suffix,{force:true});
        this.job.log.push({id,error:errorCode(error)});
      }
      this.job.done++;
      this.progress(this.job.status);
    }
    signal.throwIfAborted();
    if (!completed) fail('empty');
    await rm(scratch,{recursive:true,force:true});
    signal.throwIfAborted();
  }

  async update(input) {
    checkPolicy();
    if (this.task) fail('busy');
    const connection=this.connection;
    if (!connection?.data) fail('database');
    const {home}=connection;
    const {sources}=await readConfig(connection.data,'sources');
    const available=sources.filter(row => row.enabled!==false).map(row => row.id);
    let list=input?.sources;
    if (input?.github) {
      const url=publicSource(input.github);
      const id='github-'+digest(url).slice(0,12);
      if (!available.includes(id)) sources.push({id,ecosystem:'roblox',type:'markdown',authority:'third_party',
        name:'GitHub',enabled:true,discovery:{kind:'url_list',urls:[url]}});
      available.push(id);
      list=[id];
    }
    if (input?.enrich || input?.embed) list=[input.enrich?'enrich':'embed'];
    else if (!Array.isArray(list) || !list.length || list.some(id => !available.includes(id))) fail('schema');
    if (this.connection!==connection || this.task) fail('stale');
    const task = new AbortController();
    this.task=task;
    const {signal}=task;
    this.job={total:list.length,log:[],done:0};
    this.progress('running');
    let data;
    try {
      data=await this.stage(home);
      await copyDatabase(dbPath(connection.data),dbPath(data));
      await writeFile(join(data,'config','sources.json'),JSON.stringify({sources}),{mode:0o600});
      const configured=await readConfig(connection.data,'executor-rag');
      for (const role of ['embedding','reranker','local_llm']) if (configured[role]) configured[role].auto_start=false;
      await writeFile(join(data,'config','executor-rag.json'),JSON.stringify(configured),{mode:0o600});
      await this.processSources(connection,data,list,input,signal);
      if (this.connection!==connection) fail('stale');
      const info=this.activate(home,data);
      this.progress('done');
      return info;
    } catch (error) {
      if (data && this.connection?.data!==data) await rm(data,{recursive:true,force:true});
      this.progress(signal.aborted?'cancel':'failed');
      throw error;
    } finally { this.task=undefined; }
  }

  async search(query,requested='fast',automatic=false) {
    checkPolicy();
    if (!this.connection || !isString(query) || !query.trim()) fail('database');
    if (!['fast','balanced','maximum'].includes(requested) || query.length>12000) fail('format');
    if (query!==this.store.clean(query)) fail('secret');
    const {signal}=this.operation;
    const {url,home,data,version}=this.connection;
    const started=Date.now();
    let profile='fast';
    if (requested!=='fast' && data) {
      const models=await localModels(data,version,signal);
      if (models.vectors && models.reranker.healthy) profile=requested;
    }
    let payload;
    if (url) {
      const result=await serviceRequest(url,automatic?'/v1/plugin/context':'/v1/search',signal,{query,profile,version,max_chars:4000});
      payload=automatic?{result:{...result,results:result.top},context:{injected:result.inject,text:result.context}}:result;
    } else {
      const result=await cli(home,data,['search','--json','--context','--profile',profile,'--',query],signal);
      payload={result,context:result.context};
    }
    signal.throwIfAborted();
    const result=payload.result;
    if (result?.profile!==profile || result.version!==version || !Array.isArray(result.results)) fail('database');
    const trace=result.trace_id;
    let stages=[];
    if (/^[\w-]{1,128}$/.test(trace ?? '')) {
      if (url) {
        const response=await serviceRequest(url,'/v1/trace/'+trace,signal).catch(() => null);
        if (Array.isArray(response?.events)) stages=response.events.map(row => ({stage:row.stage,ts:row.ts}));
      } else stages=readTrace(data,trace);
    }
    signal.throwIfAborted();
    const safeText = text => this.store.clean(String(text ?? '').replace(/file:\/\/[^"'<>\s]+/gi,'[local]'));
    const details=data ? detailsForResults(data,version,result.results) : new Map();
    const raw=payload.context?.injected ? safeText(payload.context.text) : '';
    const context=raw.length<=4000 ? raw : '';
    return {
      context,profile,requested,trace,version,ms:Date.now()-started,query,stages:this.store.clean(stages),cached:result.cached,
      reason:raw && !context ? 'budget' : safeText(result.gate?.reason), fallback:profile!==requested,
      results:result.results.map((row,i) => ({
        title:safeText(row.canonical_name || row.name || row.title || row.key),
        source:safeText(row.url || row.source_url || row.sources?.[0]?.url || row.key),
        text:safeText(row.text || [row.signature,row.description,row.summary].filter(Boolean).join('\n') || row.qualified_name || row.key),
        position:i+1, score:row.score, ranks:this.store.clean(row.ranks), reasons:this.store.clean(row.reasons),
        evidence:row.entity_id || row.card ? safeText(JSON.stringify({card:row.card,status:row.card_status,relations:row.relations,
          verification:details.get(row.entity_id)},null,2)) : undefined,
        claims:this.store.clean(row.claims?.filter(claim => claim.provenance!=='hypothesis')),
      })),
    };
  }
}
