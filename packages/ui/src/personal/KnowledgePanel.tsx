import React from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { label, t } from '../lib/i18n/personal-ru';
import { reference } from './context';
import type { Action, Block, Evidence, Job, RagOperation, RagSettings } from './types';

type Model = {id?:string;healthy?:boolean;found?:boolean};
type IndexInfo = { installation?:boolean; version?:string; documents?:number; cards?:number; trusted?:boolean; candidate?:boolean; raw?:number; backups?:number; invalid?:boolean;
  service?:boolean;local?:boolean;rollback?:boolean;job?:Job;available?:string[];models?:{embedding:Model;reranker:Model;vectors?:boolean};
  sources?:{source:string;docs:number;updated:string;duplicates:number;entities:number;chunks:number;enhanced:number}[];
  contradictions?:number;cache?:{entries:number;hits:number};versions?:{id:string;time:string}[];
  candidates?:{id:string;size:number}[];queue?:{model:string;healthy:boolean;bytes:number;prompts:{stage:string;system:string;blocks:string}[]};
};

function TraceInfo({result}:{result:Evidence}) {
  return <details><summary>{result.requested} → {result.profile} · {result.ms} ms · {result.results.length}</summary>
    {result.fallback && <p className="warning">{t('ragFallback')}</p>}
    <p>{result.query} · {result.version} · {result.trace}</p>
    <p>{label(result.reason)} · {result.context.length} / 4000 · {result.cached && t('cached')}</p>
    {result.stages.map((row,i) => <small className="block" key={i}>{row.stage} · {row.ts}</small>)}
    {result.results.map(row => <p key={row.position}>#{row.position} · {row.title} · {row.score} {JSON.stringify(row.ranks)} · {row.reasons?.join(', ')}</p>)}
    {result.context && <pre>{result.context}</pre>}
  </details>;
}

export function KnowledgePanel({act,add,disconnect,settings,save,job,automatic}:{
  act:Action; add:(block:Block)=>void;disconnect:()=>void;settings:RagSettings;save:(value:RagSettings)=>void;job?:Job;automatic?:Evidence;
}) {
  const [info,setInfo] = React.useState<IndexInfo>();
  const [results,display] = React.useState<Evidence[]>([]);
  const [query,set] = React.useState('');
  const [repo,repository] = React.useState('');
  const [github,url] = React.useState('');
  const [busy,working] = React.useState(false);
  const [sources,select] = React.useState<string[]>([]);
  const [error,warn] = React.useState('');
  const [focus,pick] = React.useState(0);
  React.useEffect(() => {
    let current=true;
    void act<IndexInfo>('ragInfo').then(row => {if (current) setInfo(row);}).catch(() => {});
    return () => {current=false;};
  },[act]);
  async function run(name:string,input?:RagOperation) {
    working(true); warn('');
    try {
      if (name==='search' || name==='compare') {
        const batch=[];
        for (const profile of name==='search'?[settings.profile]:['fast','balanced','maximum']) {
          batch.push(await act<Evidence>('search',{query,profile}));
        }
        display(batch); pick(0);
      } else {
        const changed=['folder','database','detect','disconnectRag','ragUpdate','ragRollback','restore','build','index','ragRecover'].includes(name);
        if (changed) {display([]); disconnect();}
        const value = await act<IndexInfo>(name,input);
        if (name==='disconnectRag') {set(''); setInfo(undefined);return;}
        if (name==='folder'||name==='database'||value?.candidate||value?.installation) setInfo(value);
        else setInfo(await act<IndexInfo>('ragInfo'));
      }
    } catch (reason) { warn(reason instanceof Error?label(reason.message):t('offline')); display([]); }
    finally {working(false);}
  }
  const task = job ?? info?.job;
  const stats = info?.sources;
  const queue = info?.queue;
  const result = results[focus];
  const insert = (data:Block) => {
    if (settings.mode==='off') save({...settings,mode:'manual'});
    add(data);
  };
  return <div><h3>{t('knowledge')}</h3>
    <label>{t('ragMode')}<select value={settings.mode} onChange={e => {
      const mode=e.target.value;
      if (mode==='off'||mode==='manual'||mode==='auto') save({...settings,mode});
    }}><option value="off">{t('ragOff')}</option><option value="manual">{t('ragOnce')}</option><option value="auto">{t('ragAuto')}</option></select></label>
    <label>{t('depth')}<select value={settings.profile} onChange={e => {
      const profile=e.target.value;
      if (profile==='fast'||profile==='balanced'||profile==='maximum') save({...settings,profile});
    }}>{['fast','balanced','maximum'].map(row => <option key={row}>{row}</option>)}</select></label>
    <p>{t('ragAutoHint')} {t('ragBudget')}</p>
    {automatic && <TraceInfo result={automatic}/>}
    {error && <p className="warning">{error}</p>}
    {busy && <p role="status">{t('pending')}</p>}
    {task && task.status!=='idle' && <section><p>{label(task.status)} · {task.source} · {task.done}/{task.total}</p>
      <progress value={task.done} max={task.total}/>
      {['running','paused','pausing'].includes(task.status) && <div className="row wrap">
        <button onClick={() => void act(task.status==='running'?'ragPause':'ragResume')}>{t(task.status==='running'?'ragPause':'ragResume')}</button>
        <button onClick={() => void act('ragStop')}>{t('ragStop')}</button></div>}
      <details><summary>{t('ragStats')}</summary>
        {task.log.map((row,i) => <p key={i}>{row.id} · {row.error ? label(row.error):[row.fetched,row.skipped,row.failed].join(' · ')}</p>)}
      </details></section>}
    <fieldset disabled={busy}>
      <details open={!info?.version || info.candidate}>
        <summary>{t('connections')} · Executor RAG</summary>
        <p>{t('ragDesc')}</p>
        <Button variant="outline" size="sm" onClick={() => void run('detect')}>{t('connection')}</Button>
        <div className="row wrap"><Button variant="ghost" size="sm" onClick={() => void run('folder')}>{t('folder')}</Button>
          <Button variant="ghost" size="sm" onClick={() => void run('database')}>{t('databaseFile')}</Button></div>
        {info?.invalid && <p className="warning">{t('database')}</p>}
        {info?.raw !== undefined && <p>{t('raw',{backups:info.backups,raw:info.raw})}</p>}
        {info?.candidate && <p>{t('indexPending')}</p>}
        {info?.trusted && <><p>{t('buildHint')}</p>
          {info.candidate && <Button variant="outline" onClick={() => void run('restore')}>{t('restore')}</Button>}
          {Boolean(info.raw) && <><button onClick={() => void run('ragRecover')}>{t('ragRecover')}</button><p>{t('cacheHint')}</p></>}
          <button onClick={() => void run('build')}>{t('build')}</button><button onClick={() => void run('index')}>{t('index')}</button></>}
        <button onClick={() => void run('disconnectRag')}>{t('disconnectRag')}</button>
      </details>
      {info?.version && <p>{t('versionRag',{version:info.version,docs:info.documents ?? '—',cards:info.cards ?? '—'})}</p>}
      <h3>{t('local')}</h3><div className="row"><input className="grow" disabled={info?.candidate} placeholder={t('search')} value={query}
        onChange={e => set(e.target.value)} onKeyDown={e => { if (e.key==='Enter' && query) void run('search'); }}/>
        <Button variant="ghost" size="sm" disabled={!query || info?.candidate} aria-label={t('search')} onClick={() => void run('search')}><Icon name="search"/></Button></div>
      <button disabled={!query} onClick={() => void run('compare')}>{t('ragCompare')}</button>
      {results.map((item,i) => <div key={item.requested}>
        <button aria-pressed={i===focus} onClick={() => pick(i)}>{item.requested}</button>
        <TraceInfo result={item}/>
      </div>)}
      {result && <><h4>{t('results')}</h4>
        {result.fallback && <p>{t('ragFallback')}</p>}
        {result.context && <><pre>{result.context}</pre><Button onClick={() => insert(reference(result))}>{t('reference')}</Button></>}
        {!result.results.length && <p>{t('nothing')}</p>}
        {result.results.map(row => <details key={row.position}><summary>{row.position} · {row.title}</summary>
          <small>{row.source}</small><pre>{row.text}</pre>
          {row.reasons?.length ? <p>{t('ragRule')} · {row.reasons.join(', ')}</p> : null}
          {row.evidence && <details><summary>{t('ragCard')}</summary><pre>{row.evidence}</pre></details>}
          {row.claims!=null && <pre>{JSON.stringify(row.claims,null,2)}</pre>}
          <button onClick={() => insert(reference(result,[row.title,row.source,row.text].join('\n'),true))}>{t('ragPin')}</button>
        </details>)}</>}
      {info?.service && <button onClick={() => void act('ragDashboard')}>{t('ragDashboard')}</button>}
      {info?.models && <details><summary>{t('ragModels')}</summary>
        {[info.models.embedding,info.models.reranker].map((row,i) => <p key={i}>{row.id ?? (i?'Reranker':'Embedding')} · {t(row.healthy?'ragReady':'noWeights')}</p>)}
        {info.local && <><p>{t('weightsHint')}</p>
          <input value={repo} placeholder={t('weightRepo')} onChange={event => repository(event.target.value)}/>
          {(['embedding','reranker'] as const).map(role => <div key={role}><b>{role}</b>
            {(['start','choose','download'] as const).map(action => <button key={action}
              disabled={info.models?.[role].healthy || action==='download' && (!repo || info.models?.[role].found)}
              onClick={() => void run('ragWeight',{role,action,repo})}>{t(action==='start'?'useWeights':action==='choose'?'selectWeights':'getWeights')}</button>)}
          </div>)}</>}
        {!info.models.vectors && <p>{t('ragFallback')}</p>}
        {info.local && <button disabled={!info.models.embedding.healthy} onClick={() => void run('ragUpdate',{embed:true})}>{t('vectorize')}</button>}
      </details>}
      {stats && <details><summary>{t('ragSummary')}</summary>
        <p>{t('ragSource')} · {t('ragConflicts')} {info.contradictions} · {t('ragCache')} {info.cache?.hits ?? 0}/{info.cache?.entries}</p>
        {info.available?.map(id => {
          const row = stats.find(data => data.source===id);
          return <section key={id}><label><input type="checkbox" checked={sources.includes(id)}
            onChange={e => select(e.target.checked?[...sources,id]:sources.filter(item => item!==id))}/>{id}</label>
            {row ? <><div>{[row.docs,row.entities,row.chunks,row.enhanced].join(' · ')}</div>
              <small>{row.updated} · {t('ragDuplicates')} {row.duplicates}</small>
              {!row.enhanced && row.entities>0 && <p>{t('ragIncomplete')}</p>}</> : <small>{t('unavailable')}</small>}</section>;
        })}
        <button disabled={!sources.length} onClick={() => void run('ragUpdate',{sources})}>{t('ragUpdate')}</button>
        {info.versions?.map(row => <p key={row.id}>{row.id} · {row.time}</p>)}
      </details>}
      {info?.local && <><details><summary>{t('ragImport')}</summary><input type="url" value={github} placeholder={t('ragGithub')} onChange={e => url(e.target.value)}/>
        <button disabled={!github} onClick={() => void run('ragUpdate',{github})}>{t('ragImport')}</button></details>
        <button onClick={() => void run('ragExport')}>{t('ragExport')}</button>
        <details><summary>{t('ragEnrich')}</summary>
          <p>{queue?.model} · {t('ragCardCount')} · {info.candidates?.length} · {t('enrichInfo')}</p>
          {queue && <p>{t('ragBytes',{bytes:queue.bytes})}</p>}
          <pre>{JSON.stringify(info.candidates,null,2)}</pre>
          {queue?.prompts.map(item => <details key={item.stage}><summary>{item.stage}</summary><pre>{item.system}</pre><pre>{item.blocks}</pre></details>)}
          {!queue?.healthy && <p>{t('noWeights')}</p>}
          <button disabled={!queue?.healthy || !info.candidates?.length} onClick={() => queue && info.version &&
            void run('ragUpdate',{enrich:true,model:queue.model,version:info.version})}>{t('ragConfirm')}</button>
        </details></>}
      {info?.rollback && <button onClick={() => void run('ragRollback')}>{t('ragRollback')}</button>}
      <button onClick={() => void run('ragInfo')}>{t('ragStatus')}</button>
    </fieldset>
  </div>;
}
