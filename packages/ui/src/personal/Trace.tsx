import React from 'react';
import { Button } from '@/components/ui/button';
import { label, t } from '../lib/i18n/personal-ru';
import { when } from './format';
import type { Entry, Action, Mark } from './types';

const nameOf = (row:Entry) => row.kind === 'input' ? t('input') : row.kind === 'message' ? row.model
  : row.kind === 'end' ? t('endRun') : row.name + ' · ' + t(row.kind === 'tool' ? 'eventTool':'eventResult');
const keyOf = (row:Entry) => row.run + '/' + row.call;
const stamp = (value:number) => new Date(value - new Date(value).getTimezoneOffset()*60000).toISOString().slice(0,23);
const severity = (row:Entry) => {
  if (row.mark) return row.mark.type;
  if (row.verified) return 'verified';
  if (row.kind === 'end' && row.status !== 'ok' || row.kind === 'result' && row.status !== 'ok') return 'blocked';
  if (row.kind === 'message' && row.text?.toLowerCase().includes('огромная находка')) return 'attention';
  return 'observed';
};

export function ToolEvidence({ entries, result }: { entries:Entry[]; result:Entry }) {
  const call = entries.find(row => row.kind === 'tool' && keyOf(row) === keyOf(result));
  const next = entries.find(row => row.kind === 'request' && row.run === result.run && row.seq > result.seq);
  const sent = next?.body?.messages?.find(m => m.role === 'tool' && m.tool_call_id === result.call)?.content;
  const bytes = (text:string) => new TextEncoder().encode(text).length;
  const args = JSON.stringify(call?.args);
  return <details id={result.id}>
    <summary>{result.name} · {label(result.status)} · {result.ms != null ? t('ms',{n:result.ms}) : when(result.time)}
      {call?.description && <span className="truncate block">{call.description}</span>}</summary>
    <p>{result.call} · {when(result.time)}</p>
    <b>{t('arguments')} · {args ? bytes(args) : '—'} B</b><pre>{args ?? t('missingBody')}</pre>
    <b>{t('eventResult')} · {result.text ? bytes(result.text) : '—'} B</b><pre>{result.text ?? t('missingBody')}</pre>
    <p>{t('reached')} · {sent == null ? t('noForward') : sent === result.text ? t('uncut') : t('clipped')}</p>
    {sent != null && sent !== result.text && <pre>{JSON.stringify(sent)}</pre>}
  </details>;
}

export function Timeline({ entries, selected, mark, jump, explain, act, annotate, jev }: {
  entries:Entry[]; selected:string[]; mark:(ids:string[])=>void; jump:(id:string)=>void; explain:()=>void; act:Action; annotate:(id:string,mark:Mark)=>void; jev:boolean;
}) {
  const rows = React.useMemo(() => entries.filter(row => !['explain','jev'].includes(row.mode) &&
    ['input','message','tool','result','end'].includes(row.kind)),[entries]);
  const [assessment,report] = React.useState<{items:{id:string;text:string}[];fingerprint:string;decisions?:{id:string;label:string;protected:boolean}[];error?:string;cached?:boolean;ms?:number;actual?:number}>();
  const [zoom,setZoom] = React.useState(1);
  const [range,setRange] = React.useState<[number,number]>();
  const [from,setFrom] = React.useState('');
  const [to,setTo] = React.useState('');
  const [run,setRun] = React.useState('');
  const [filter,setFilter] = React.useState('');
  const [page,setPage] = React.useState(0);
  const drag = React.useRef<{start:number;left:number;right:number}>(undefined);
  const first = rows[0]?.time ?? 0;
  const last = Math.max(first + 1,rows.at(-1)?.time ?? 0);
  const [a,b] = range ?? [first,last];
  const span = (last-first)/zoom;
  const left = Math.max(first,Math.min(last-span,(a+b-span)/2));
  const right = left + span;
  const pos = (time:number) => Math.min(100,Math.max(0,100*(time-left)/span));
  const ids = new Set(selected);
  const runs = new Map(rows.map(row => [row.run,row.time]));
  const matches = rows.filter(row => (!run || row.run === run) && (!filter || severity(row) === filter));
  const choose = (start:number,end:number) => {
    const lo = Math.min(start,end), hi = Math.max(start,end);
    setRange([lo,hi]);
    mark(matches.filter(row => row.time >= lo && row.time <= hi).map(row => row.id));
  };
  const dragTo = (e:React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const [min,max] = drag.current ? [drag.current.left,drag.current.right] : [left,right];
    return Math.round(min + Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width))*(max-min));
  };
  const markers = new Map<number,string>();
  for (const row of matches) {
    if (row.time < left || row.time > right) continue;
    const bin = Math.round(pos(row.time)*2);
    if (!markers.has(bin) || severity(row) !== 'observed') markers.set(bin,severity(row));
  }
  const end = Math.max(0,matches.length-page*80);
  return <><h3>{t('events')} · {rows.length}</h3>
    {!rows.length ? <p>{t('nothing')}</p> : <>
      <div className="row">
        <select aria-label={t('runPick')} value={run} onChange={e => { setRun(e.target.value); setPage(0); }}>
          <option value="">{t('allRuns')}</option>
          {[...runs].reverse().map(([id,date]) => <option key={id} value={id}>{when(date)} · {id.slice(0,8)}</option>)}
        </select>
        <select aria-label={t('markers')} value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }}>
          <option value="">{t('markers')}</option>
          {['observed','attention','blocked','verified'].map(key => <option key={key} value={key}>{label(key)}</option>)}
        </select>
      </div>
      {run && <button onClick={() => mark(matches.map(row => row.id))}>{t('selectRun')}</button>}
      <div className="trace-track" title={t('dragHint')} onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {start:dragTo(e),left,right};
      }} onPointerMove={e => {
        if (drag.current) setRange([Math.min(drag.current.start,dragTo(e)),Math.max(drag.current.start,dragTo(e))]);
      }} onPointerUp={e => {
        if (drag.current) choose(drag.current.start,dragTo(e));
        drag.current=undefined;
      }} onLostPointerCapture={() => { drag.current=undefined; }}>
        <span style={{insetInlineStart:pos(a)+'%',inlineSize:(pos(b)-pos(a))+'%'}}/>
        {Array.from(markers,([x,level]) => <i key={x} className={level} style={{insetInlineStart:x/2+'%'}}/>)}
      </div>
      <div className="row"><small>{stamp(left).slice(11,19)}</small>
        <input type="range" min="1" max="60" aria-label={t('zoom')} value={zoom} onChange={e => setZoom(+e.target.value)}/>
        <small>{stamp(right).slice(11,19)}</small></div>
      <details><summary>{t('exactRange')} · ×{zoom}</summary>
        <p>{t('dragHint')}</p>
        {([a,b] as const).map((value,i) => <div key={i}>
          <label>{t(i ? 'timeTo':'timeFrom')}<input type="datetime-local" step="0.001" value={stamp(value)}
            onChange={e => { const time = Date.parse(e.target.value); if (Number.isFinite(time)) choose(i?a:time,i?time:b); }}/></label>
          <input type="range" aria-label={t(i ? 'timeTo':'timeFrom')} min={first} max={last} step={1} value={value}
            onChange={e => choose(i?a:+e.target.value,i?+e.target.value:b)}/>
        </div>)}
        <button onClick={() => choose(a,b)}>{t('selectRange')}</button>
        <div className="row"><input type="number" placeholder={t('startSeq')} value={from} onChange={e => setFrom(e.target.value)}/>
          <input type="number" placeholder={t('endSeq')} value={to} onChange={e => setTo(e.target.value)}/></div>
        <button disabled={!from || !to || +from > +to} onClick={() => mark(matches.filter(row => row.seq >= +from && row.seq <= +to).map(row => row.id))}>{t('byEvents')}</button>
      </details>
      <div className="row wrap"><Button size="sm" variant="outline" disabled={!selected.length} onClick={explain}>{t('manual')} · {selected.length}</Button>
        <button onClick={() => { setRange(undefined); setZoom(1); mark([]); }}>{t('clearRange')}</button></div>
      {jev && selected.length>0 && <details><summary>{t('classify')}</summary><p>{t('assessmentHint')}</p>
        <button onClick={async () => report(await act<NonNullable<typeof assessment>>('assess',{session:rows[0].session,ids:selected}))}>{t('preview')}</button>
        {assessment && <><pre>{JSON.stringify(assessment.items,null,2)}</pre>
          <button onClick={async () => report(await act<NonNullable<typeof assessment>>('assess',{session:rows[0].session,ids:selected,confirm:assessment.fingerprint}))}>{t('classify')}</button>
          {assessment.error && <p>{label(assessment.error)}</p>}
          {assessment.decisions?.map(row => <p key={row.id}>{row.id} · {label(row.label)} {row.protected && t('protectedBlock')}</p>)}
          <small>{assessment.ms} ms · {assessment.cached ? t('cached') : assessment.actual ?? '—'}</small></>}
      </details>}
      {matches.slice(Math.max(0,end-80),end).reverse().map(row => <div key={row.id}><div className="row log">
        <input type="checkbox" aria-label={t('range')+' #'+row.seq} checked={ids.has(row.id)}
          onChange={() => mark(ids.has(row.id) ? selected.filter(id => id !== row.id) : [...selected,row.id])}/>
        <Button variant="ghost" size="sm" onClick={() => jump(row.id)}>
          <small className={severity(row)}>● #{row.seq} · {stamp(row.time).slice(11,19)} · {t(severity(row))}</small>
          <span>{nameOf(row)} · {row.text || label(row.status || row.mode)}</span></Button>
        {row.call && <button title={t('callPair')} aria-label={t('callPair')} onClick={() =>
          mark([...new Set([...selected,...rows.filter(item => keyOf(item)===keyOf(row)).map(item => item.id)])])}>↔</button>}
      </div>
      <details className="event-mark"><summary>{t('editMarker')} · {row.mark?.priority?.toFixed(2) ?? t('noRating')}</summary>
        <p>{row.mode} · {row.run} · {row.id} · {row.verified ? t('verified') : t('noInference')}</p>
        <p>{t('priorities')}</p>
        <input type="number" step="0.01" min={0.01} max={1} placeholder={t('priority')} defaultValue={row.mark?.priority}
          onBlur={e => {
            if (!e.target.validity.valid) return;
            const score = +e.target.value;
            annotate(row.id,{priority:score||undefined,type:score>=0.8?'blocked':score>=0.4?'attention':'observed',reason:row.mark?.reason ?? ''});
          }}/>
        <input placeholder={t('evidence')} defaultValue={row.mark?.reason} onBlur={e => annotate(row.id,{type:severity(row)==='blocked'?'blocked':severity(row)==='attention'?'attention':'observed',...row.mark,reason:e.target.value})}/>
      </details></div>)}
      {end>80 && <button onClick={() => setPage(page+1)}>{t('moreRows')}</button>}
      {page>0 && <button onClick={() => setPage(0)}>{t('firstPage')}</button>}
    </>}
  </>;
}
