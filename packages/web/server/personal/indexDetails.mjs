import { DatabaseSync, backup } from 'node:sqlite';
import { join } from 'node:path';
import { access, readFile } from 'node:fs/promises';
import { fail, checkPolicy } from './boundary.mjs';

export const dbPath = data => join(data,'data','executor-rag.db');
export const readConfig = async (data,name) => JSON.parse(await readFile(join(data,'config',name+'.json'),'utf8'));
export async function copyDatabase(file, destination) {
  const db = new DatabaseSync(file,{readOnly:true});
  try { await backup(db,destination); } finally { db.close(); }
}

function query(data,fn) {
  const db = new DatabaseSync(dbPath(data),{readOnly:true});
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    if (db.prepare("SELECT value FROM meta WHERE key='schema_version'").get()?.value !== '1') fail('database');
    return fn(db);
  } finally { db.close(); }
}

export function inventory(data,version) {
  return query(data,db => {
    const sources = db.prepare(
      'SELECT source_id AS source, count(*) AS docs, max(fetched_at) AS updated, count(*)-count(DISTINCT raw_hash) AS duplicates FROM document WHERE version_id=? GROUP BY source_id'
    ).all(version);
    const count = (sql,source) => db.prepare(sql).get(version,source).n;
    for (const row of sources) {
      row.entities = count('SELECT count(*) n FROM entity WHERE version_id=? AND source_id=?',row.source);
      row.chunks = count('SELECT count(*) n FROM chunk WHERE version_id=? AND source_id=?',row.source);
      row.enhanced = count("SELECT count(*) n FROM entity e JOIN card c ON c.entity_id=e.id AND c.version_id=e.version_id WHERE e.version_id=? AND e.source_id=? AND c.status!='deterministic'",row.source);
    }
    const contradictions = db.prepare("SELECT count(*) n FROM contradiction WHERE version_id=? AND status='open'").get(version).n;
    const versions = db.prepare('SELECT version_id AS id,created_at AS time,status FROM kb_version ORDER BY created_at DESC LIMIT 25').all();
    const cache = db.prepare('SELECT COUNT(*) AS entries, sum(hits) AS hits FROM retrieval_cache WHERE version_id=?').get(version);
    const candidates = db.prepare("SELECT e.id,length(e.description) AS size FROM entity e LEFT JOIN card c ON e.version_id=c.version_id AND e.id=c.entity_id WHERE e.version_id=? AND (c.status='deterministic' OR c.entity_id IS NULL) ORDER BY e.id LIMIT 20").all(version);
    return {sources,contradictions,versions,cache,candidates};
  });
}

export function detailsForResults(data,version,results) {
  return query(data,db => {
    const card=db.prepare('SELECT search_ru, synonyms_json, status, verification_json, updated_at FROM card WHERE version_id=? AND entity_id=?');
    const history=db.prepare('SELECT action, reason, model, created_at FROM claim_history WHERE version_id=? AND entity_id=? ORDER BY id DESC LIMIT 20');
    const references=db.prepare("SELECT c.field,c.provenance_type,c.verification_status,c.verified_at,c.document_id,d.canonical_url,c.span_start,c.span_end FROM claim c JOIN document d ON c.document_id=d.id AND c.version_id=d.version_id WHERE c.version_id=? AND c.entity_id=? AND c.provenance_type!='hypothesis' ORDER BY c.id LIMIT 40");
    const evidence = new Map();
    for (const {entity_id:id} of results) if (id) {
      evidence.set(id,{card:card.get(version,id),history:history.all(version,id),sources:references.all(version,id)});
    }
    return evidence;
  });
}

export function readTrace(data,trace) {
  return query(data,db => db.prepare('SELECT stage,ts FROM trace WHERE trace_id=? ORDER BY id LIMIT 100').all(trace));
}

export function compatible(data,version,spec) {
  return query(data,db => {
    const row = db.prepare("SELECT count(*) AS n, sum(CASE WHEN e.dim=? AND length(e.vec)=4*e.dim AND c.embedding_version='1' AND c.embedding_model=e.model THEN 1 ELSE 0 END) AS valid FROM embedding e JOIN chunk c ON c.version_id=e.version_id AND c.id=e.chunk_id WHERE e.version_id=? AND e.model=?").get(spec.dim,version,spec.id);
    return row.n>0 && row.valid===row.n;
  });
}

export function loopback(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  return url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname) &&
    !url.username && !url.password && !url.search && !url.hash;
}
export async function probe(spec,signal) {
  if (!spec || !loopback(spec.base_url)) return {healthy:false};
  const url = new URL('/health',spec.base_url);
  const healthy = await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(1400)]),redirect:'error'})
    .then(res => res.ok).catch(() => false);
  return {id:spec.id ?? spec.model,healthy,found:spec.model_path && await access(spec.model_path).then(() => true,()=>false)};
}

export async function localModels(data,version,signal) {
  const {embedding,reranker} = await readConfig(data,'executor-rag');
  const [emb,rank] = await Promise.all([probe(embedding,signal),probe(reranker,signal)]);
  return {embedding:emb,reranker:rank,vectors:emb.healthy && compatible(data,version,embedding)};
}

export async function localQueue(home,signal) {
  const {tasks,providers} = await readConfig(home,'llm');
  const stages = ['extractor','verifier','synthesizer'];
  const local = providers?.local;
  if (!local?.model || !loopback(local.base_url) || local.api_key_env || stages.some(name => tasks?.[name]?.provider!=='local')) return;
  const {healthy} = await probe(local,signal);
  return {healthy,model:local.model,
    config:{enabled:true,providers:{local:{type:'openai_compatible',model:local.model,base_url:local.base_url,api_key_env:'',retries:0}},
      tasks:Object.fromEntries(stages.map(name => [name,{provider:'local',model:local.model,
        temperature:tasks[name].temperature,max_tokens:tasks[name].max_tokens}])),
      enrichment:{max_workers:1,retries:0}}};
}

export async function serviceRequest(url,path,signal,payload) {
  checkPolicy();
  if (!loopback(url)) fail('url');
  const response = await fetch(url+path,{method:payload?'POST':'GET',signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),
    redirect:'error',headers:{'content-type':'application/json'},body:payload ? JSON.stringify(payload) : undefined});
  if (!response.ok) fail('offline');
  return response.json();
}

export function publicSource(value) {
  let url;
  try { url = new URL(value); } catch { fail('url'); }
  if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash || url.port) fail('url');
  if (url.hostname==='github.com' && /^\/[\w.-]+\/[\w.-]+\/blob\//.test(url.pathname)) {
    url.hostname='raw.githubusercontent.com';
    url.pathname=url.pathname.replace('/blob/','/');
  }
  if (url.hostname!=='raw.githubusercontent.com' || !/^\/[\w.-]+\/[\w.-]+\/[\w.-]+\/[\w./%-]+\.(mdx?|txt)$/i.test(url.pathname)) fail('url');
  return url.href;
}
