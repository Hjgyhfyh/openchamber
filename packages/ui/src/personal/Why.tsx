import React from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { t, label } from '../lib/i18n/personal-ru';
import type { Entry, SelectionInput, Usage } from './types';

export function Why({answer,entries,inspect,compare,jump,discuss,note,replay,cost}:{
  answer:Entry; entries:Entry[]; inspect:(item:Entry)=>void; compare:(item:Entry)=>void;
  jump:(id:string)=>void; discuss:(text:string)=>void; note:(text:string)=>void;
  replay:(ids:string[],additions:SelectionInput['additions'],omit:string[])=>void; cost?:Usage;
}) {
  const [open,toggle]=React.useState(false);
  const [memory,addMemory]=React.useState(false);
  const [rag,addRag]=React.useState(false);
  const [filter,apply]=React.useState(false);
  if (!open) return <button className="attempt" onClick={() => toggle(true)}>{t('whyAnswer')}</button>;
  const rows=entries.filter(row => row.run===answer.run && row.seq<=answer.seq);
  const steps=rows.filter(row => row.kind==='request');
  const current=steps.find(row => row.attempt===answer.attempt);
  const selected=rows.filter(row => ['input','tool','result','message'].includes(row.kind));
  const signals=rows.filter(row => row.kind==='result');
  const calls=rows.filter(row => row.kind==='tool');
  const removed=current?.comparison?.rows.filter(row => row.removed && selected.some(item => item.id===row.id)) ?? [];
  const original=selected.map(row => '[#'+row.seq+'] '+(row.text ?? row.name ?? '')).join('\n');
  const lookup=(prefix:string) => current?.origins?.flatMap((origin,i) => {
    const text=z.string().safeParse(current.body?.messages?.[i]?.content);
    return origin.source.startsWith(prefix) && text.success ? [text.data] : [];
  }).join('\n') ?? '';
  const facts=[lookup('memory ·'),lookup(t('projectCard'))].filter(Boolean).join('\n');
  const reference=lookup('Executor RAG');
  const missing=signals.some(row => row.text && !steps.some(step => step.seq>row.seq &&
    step.body?.messages?.some(msg => msg.tool_call_id===row.call && msg.content===row.text)));
  return <section className="diagnostic">
    <div className="row"><b>{t('whyAnswer')}</b><button className="push" onClick={() => toggle(false)}>{t('close')}</button></div>
    <p>{t('observedOnly')}</p><b>{t('proof')}</b>
    {selected.map(row => <div key={row.id}><button className="attempt" onClick={() => jump(row.id)}>#{row.seq} · {
      row.kind==='input'?t('priorInput'):row.kind==='message'?row.model:row.name} · {label(row.status ?? row.kind)}</button>
      {row.kind==='input' && <pre>{row.text}</pre>}</div>)}
    {steps.map(row => <div key={row.id}>
      <button className="attempt" disabled={!row.body} onClick={() => inspect(row)}>
        #{row.seq} · {row.body ? t('sentBody') : t('noSnapshot')} · MCP {row.body?.tools?.length ?? '—'}</button>
      {row.comparison && <button className="attempt" onClick={() => compare(row)}>
        JEV · {t('reviewProposed')} {row.comparison.rows.filter(item => item.proposed).length} · {t('reviewApplied')} {row.comparison.rows.filter(item => item.removed).length}
        · {t('restored')} {row.comparison.rows.filter(item => item.reason==='restored').length}</button>}
    </div>)}
    {calls.length!==signals.length && <p>{t('protocolNoResult')}</p>}
    <details><summary>{t('extraSources')}</summary><b>{t('memory')}</b><pre>{facts || '—'}</pre><b>RAG</b><pre>{reference || '—'}</pre></details>
    <p>{signals.some(row => row.verified) ? t('verifiedEvidence') : t('notProven')}</p>
    <p>{cost?.ms ?? '—'} ms · {cost?.output && cost.ms ? (1000*cost.output/cost.ms).toFixed(1) : '—'} tok/s · {cost?.actual ?? t('noCost')}</p>
    <b>{t('causeHypothesis')}</b>
    <p>{!current?.body ? t('sourcesGone') : missing ? t('truncatedHint') : !signals.some(row => row.verified) ? t('missingEvidence') : t('unknown')}</p>
    <b>{t('replay')}</b><p>{t('replayHint')}</p>
    <label><input type="checkbox" checked={memory} disabled={!facts} onChange={e => addMemory(e.target.checked)}/>{t('insertMemory')}</label>
    <label><input type="checkbox" checked={rag} disabled={!reference} onChange={e => addRag(e.target.checked)}/>{t('insertRag')}</label>
    <label><input type="checkbox" checked={filter} disabled={!removed.length} onChange={e => apply(e.target.checked)}/>{t('replayFilter')} · {removed.length}</label>
    <div className="row wrap">
      <Button size="sm" variant="outline" onClick={() => {
        const additions:SelectionInput['additions']=[];
        if (memory) additions.push({source:'memory',text:facts});
        if (rag) additions.push({source:'rag',text:reference});
        replay(selected.map(row => row.id),additions,filter ? removed.map(row => row.id):[]);
      }}>{t('preview')}</Button>
      <button onClick={() => discuss(original)}>{t('discuss')}</button>
      <button onClick={() => note(answer.text ?? '')}>{t('idea')}</button>
    </div>
  </section>;
}
