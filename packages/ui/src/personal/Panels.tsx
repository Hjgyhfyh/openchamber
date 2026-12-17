import React from 'react';
import { UsageProgressBar } from '@/components/sections/usage/UsageProgressBar';
import { Button } from '@/components/ui/button';
import { json, when } from './format';
import { Icon } from '../components/icon/Icon';
import { label, t } from '../lib/i18n/personal-ru';
import { Modal } from './Settings';
import type { Attachment, Action, Body, Entry, ExcludeSource, Snapshot, State } from './types';

const size = (text: string) => t('sizes',{ bytes:new TextEncoder().encode(text).length,tokens:Math.ceil(text.length/3) });

export function Frame({ file, take }: { file: Attachment; take: (file: Attachment) => void }) {
  const video = React.useRef<HTMLVideoElement>(null);
  return <><video controls src={file.data} ref={video} />
    <Button size="sm" variant="ghost" onClick={() => {
      const current = video.current;
      if (!current?.videoWidth) return;
      const canvas = document.createElement('canvas');
      canvas.width = current.videoWidth; canvas.height = current.videoHeight;
      canvas.getContext('2d')?.drawImage(current,0,0);
      take({ type:'image/png', data:canvas.toDataURL(), name:file.name + '.png' });
    }}>{t('frame')}</Button></>;
}

function Highlight({ text, search }: { text: string; search: string }) {
  if (!search) return <pre>{text}</pre>;
  const parts = text.split(search);
  return <pre>{parts.map((part,index) => <React.Fragment key={index}>{index > 0 && <mark>{search}</mark>}{part}</React.Fragment>)}</pre>;
}

function sections(body?: Body, origins?: Snapshot['origins']) {
  if (!body) return [];
  const { messages = [], tools = [], ...options } = body;
  return [...messages.map((item,index) => ({
    name:[item.role, label(origins?.[index]?.source ?? ''), ...(origins?.[index]?.files ?? [])].filter(Boolean).join(' · '),
    text: json(item),
  })), ...tools.map(tool => ({ name:'MCP',text:json(tool) })),
    { name:t('settings'),text:json(options) }];
}

export function Inspector({ snapshot, close, send, source, excluded, exclude, busy }: {
  snapshot: Snapshot; close: () => void; send?: () => void; source: string; excluded: string[];
  exclude: ExcludeSource; busy: boolean;
}) {
  const [query, search] = React.useState('');
  const [tab, select] = React.useState<'sources'|'body'|'diff'|'inspection'>('sources');
  const content = json(snapshot.body);
  const items = sections(snapshot.body, snapshot.origins);
  const before = sections(snapshot.previous);
  const diagnostics = json({
    attempt: snapshot.attempt ?? null, time: snapshot.timestamp ?? null, status: snapshot.status ?? null,
    provider: snapshot.provider, model: snapshot.body.model ?? null, tools: snapshot.body.tools?.length ?? 0,
    messages: (snapshot.body.messages ?? []).map(item => ({ role: item.role, bytes: new TextEncoder().encode(json(item)).length })),
  });
  const omitted = [...excluded,...snapshot.removed ?? []];
  return <Modal title={t(send ? 'preview' : 'sentBody')} close={close}>
    <div className="inset">
      <b>{label(snapshot.provider)} · {snapshot.body.model} · {size(content)}</b> {snapshot.timestamp && when(snapshot.timestamp)}
      {snapshot.attempt && <small>{snapshot.attempt}</small>}
      {snapshot.confirmed && <p>{t('matched')}</p>}
      <p>{send ? t('estimated') : label(snapshot.status ?? 'pending')} · {t('boundary')}</p>
      {send && snapshot.body.tools?.length ? <small>{t('modelBoundary')}</small> : null}
      <nav className="tabs wrap">{(['sources','body','diff','inspection'] as const).map(key =>
        <Button variant="ghost" size="sm" key={key} aria-pressed={tab === key} onClick={() => select(key)}>{t(key)}</Button>)}
        <input placeholder={t('search')} value={query} onChange={e => search(e.target.value)}/></nav>
    </div>
    <div className="form scroll">
      {tab === 'inspection' && <><p>{t('diagnosticsHint')}</p><Highlight text={diagnostics} search={query}/></>}
      {tab === 'body' && <Highlight text={content} search={query}/>}
      {tab === 'sources' && <>
        {items.map(({name,text},index) => {
          const origin = snapshot.origins?.[index];
          const block = origin?.block;
          return <section key={index}><b>{index+1} · {name}</b> <small>{size(text)}</small>
            {send && block != null && <Button variant="ghost" size="sm" disabled={busy} onClick={() => exclude('block',block)}>{t('exclude')}</Button>}
            {send && origin?.files?.map((file,i) =>
              <Button key={i} variant="ghost" size="sm" disabled={busy} onClick={() => exclude('file',i)}>{t('excludeFile',{file})}</Button>)}
            {items.slice(0,index).some(item => item.text === text) && <p className="warning">{t('duplicates')}</p>}
            <Highlight text={text} search={query}/></section>;
        })}
        {omitted.length > 0 && <section><b>{t('manualExclusion')}</b>
          {omitted.map((item,i) => <Highlight key={i} text={item} search={query}/>)}</section>}
      </>}
      {tab === 'diff' && <>
        {send && <><b>{t('custom')}</b><Highlight text={source} search={query}/><b>{t('instructions')}</b>
          <Highlight text={String(snapshot.body.messages?.find(row => row.role === 'system')?.content ?? '')} search={query}/></>}
        {snapshot.previous && json(snapshot.previous) === content && <p>{t('noChanges')}</p>}
        {snapshot.previous && Array.from({length:Math.max(items.length,before.length)},(_,i) =>
          before[i]?.text === items[i]?.text ? null : <section key={i}>
            {before[i] && <div className="removed"><b>{t('beforeSend')}</b><Highlight text={before[i].text} search={query}/></div>}
            {items[i] && <div className="added"><b>{send ? t('prepared') : t('sentBody')}</b><Highlight text={items[i].text} search={query}/></div>}</section>)}
        {!snapshot.previous && !send && !snapshot.confirmed && <p>{t('missingBody')}</p>}
      </>}
    </div>
    <footer><Button variant="ghost" size="sm" onClick={() => void navigator.clipboard.writeText(tab === 'inspection' ? diagnostics : content)}>{t('copy')}</Button>
      <Button variant="ghost" size="sm" onClick={close}>{t('back')}</Button>{send && <Button disabled={busy} onClick={send}>{t(busy ? 'rebuilding':'send')}</Button>}</footer>
  </Modal>;
}

type Evidence = { context: string; results: { source: string; title: string; text: string }[] };
type IndexInfo = { version?: string; documents?: number; cards?: number; trusted?: boolean; candidate?: boolean; raw?: number; backups?: number; invalid?: boolean };
export function KnowledgePanel({ act, add, disconnect }: { act: Action; disconnect: () => void; add: (text: string) => void }) {
  const [info, setInfo] = React.useState<IndexInfo>();
  const [result, setResult] = React.useState<Evidence>();
  const [query, set] = React.useState('');
  const [busy, working] = React.useState(false);
  async function run(name: string) {
    working(true);
    try {
      if (name === 'search') setResult(await act<Evidence>('search',query));
      else {
        setInfo(await act<IndexInfo>(name)); setResult(undefined);
        if (name === 'disconnectRag') { set(''); disconnect(); }
      }
    } catch { setResult(undefined); } finally { working(false); }
  }
  return <div><h3>{t('knowledge')}</h3>
    <p>{t('ragDesc')}</p>
    <fieldset disabled={busy}>
      <Button variant="outline" onClick={() => void run('detect')}>{t('connection')}</Button>
      <div className="row wrap"><Button variant="ghost" size="sm" onClick={() => void run('folder')}>{t('folder')}</Button>
        <Button variant="ghost" size="sm" onClick={() => void run('database')}>{t('databaseFile')}</Button></div>
      {info?.candidate && <p>{t('indexPending')}</p>}
      {info?.invalid && <p className="warning">{t('database')}</p>}
      {info?.version && <p>{t('versionRag',{version:info.version,docs:info.documents ?? '—',cards:info.cards ?? '—'})}</p>}
      {info?.raw !== undefined && <p>{t('raw',{backups:info.backups,raw:info.raw})}</p>}
      {info?.trusted && <><p>{t('buildHint')}</p>
        {info.candidate && <Button variant="outline" onClick={() => void run('restore')}>{t('restore')}</Button>}
        <Button variant="ghost" size="sm" onClick={() => void run('build')}>{t('build')}</Button><Button variant="ghost" size="sm" onClick={() => void run('index')}>{t('index')}</Button></>}
      <h3>{t('local')}</h3><div className="row"><input className="grow" disabled={info?.candidate} placeholder={t('search')} value={query}
        onChange={e => set(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && query) void run('search'); }}/>
        <Button variant="ghost" size="sm" disabled={!query || info?.candidate} aria-label={t('search')} onClick={() => void run('search')}><Icon name="search"/></Button></div>
      <Button variant="ghost" size="sm" onClick={() => void run('disconnectRag')}>{t('disconnectRag')}</Button>
      {busy && <p>{t('pending')}</p>}
      {result && <><h4>{t('results')}</h4>{result.context && <><pre>{result.context}</pre>
        <Button onClick={() => add(result.context)}>{t('reference')}</Button></>}
        {result.results.length === 0 && <p>{t('nothing')}</p>}
        {result.results.map((row,i) => <details key={i}><summary>{row.title}</summary><small>{row.source}</small><pre>{row.text}</pre>
          <Button variant="ghost" size="sm" onClick={() => add([row.title,row.source,row.text].join('\n'))}>{t('reference')}</Button></details>)}</>}
    </fieldset></div>;
}

const money = (rows: State['costs'], key: 'actual'|'estimate' = 'actual') => {
  const bills = rows.flatMap(row => row[key] == null ? [] : [row[key]]);
  return bills.length ? '$' + bills.reduce((sum,n) => sum + n,0).toLocaleString('ru-RU',{ maximumFractionDigits:9 }) : '—';
};
export function Meters({ state, open }: { state: State; open: () => void }) {
  const values = Object.values(state.quota.windows ?? {}).map(item => item.usedPercent);
  const charges = state.costs.filter(row => row.provider === 'jev');
  return <div className="meters row">
    <Button variant="ghost" size="sm" onClick={open} aria-label={t('go')}><b>Go</b><div className="flex flex-col gap-0.5">
      {values.map((n,i) => <UsageProgressBar key={i} percent={n} continuous className="h-[3px] w-6"/>)}
    </div>
      {values.length ? Math.round(Math.max(...values))+'%' : '—'}</Button>
    <Button variant="ghost" size="sm" onClick={open} aria-label={t('jev')}><b>JEV</b><span className="text-muted-foreground">{t('spending')}</span>{money(charges)}</Button></div>;
}

export function Costs({ state, session, act, refresh }: { state: State; session: string; act: Action; refresh: () => Promise<void> }) {
  const { quota, costs } = state;
  const [filter, set] = React.useState('');
  const [only, scope] = React.useState(false);
  const [date, since] = React.useState('');
  const [end, until] = React.useState('');
  const [project, select] = React.useState('');
  const sessions = new Map(state.sessions.map(item => [item.session,item]));
  const projects = new Map(state.profiles.map(item => [item.id,item.name]));
  const rows = costs.filter(row => {
    const owner = sessions.get(row.session);
    if (only && row.session !== session || project && owner?.profile !== project) return false;
    if (date && row.time < Date.parse(date+'T00:00:00') || end && row.time > Date.parse(end+'T23:59:59.999')) return false;
    const search = [row.provider,row.model,label(row.kind),row.session,row.run,row.attempt,owner?.title,owner?.target];
    return search.join(' ').toLowerCase().includes(filter.toLowerCase());
  });
  const jev = costs.filter(row => row.provider === 'jev');
  const [busy, working] = React.useState(false);
  return <><div className="row"><b>{t('go')}</b><Button variant="ghost" size="sm" disabled={busy} className="push" onClick={async () => {
    working(true); try { await act('quota'); await refresh(); } finally { working(false); }
  }}><Icon name="refresh"/>{t('refresh')}</Button></div>
    {Object.entries(quota.windows ?? {}).map(([key,row]) => <section key={key}>
      <div className="row">{t(key === '5h' ? 'hours' : key === 'weekly' ? 'week' : 'month')}<b className="push">{row.usedPercent.toFixed(1)}%</b></div>
      <UsageProgressBar percent={row.usedPercent} continuous className="h-1 my-1.5"/><small>{t('resetAt')} · {when(row.resetAt)}</small>
    </section>)}
    <p>{t('sync')} · {when(quota.time)}</p>
    {!quota.time && <p>{t('noUsage')}</p>}
    {(quota.error || quota.time && Date.now()-quota.time > 600000) && <p className="warning">{t('staleData')} · {label(quota.error ?? '')}</p>}
    <h3>{t('jev')}</h3><b>{t('spending')} {money(jev)}</b><p>{t('balance')} · {t('costHint')}</p>
    {jev.length > 0 && <><p>{t('since',{date:when(jev.at(-1)?.time)})}</p>
      <p>{t('last')} {money(jev.slice(0,1))} · {t('session')} {money(jev.filter(row => row.session === session))}</p></>}
    {jev.every(row => row.actual == null) ? <p>{t('noPrice')}</p> : jev.some(row => row.actual == null) && <p>{t('partialCosts')}</p>}
    {state.active.length > 0 && <p role="status">{t('computing')}</p>}
    <h3>{t('history')}</h3>
    <select value={project} aria-label={t('profiles')} onChange={event => select(event.target.value)}>
      <option value="">{t('allProjects')}</option>
      {Array.from(projects,([id,name]) => <option value={id} key={id}>{name}</option>)}
    </select>
    <input placeholder={t('costFilter')} value={filter} onChange={e => set(e.target.value)}/>
    <label>{t('periodStart')}<input type="date" value={date} onChange={e => since(e.target.value)}/></label>
    <label>{t('periodEnd')}<input type="date" value={end} onChange={e => until(e.target.value)}/></label>
    <label><input type="checkbox" checked={only} onChange={e => scope(e.target.checked)}/>{t('session')}</label>
    <p>{t('confirmedCosts')} {money(rows)}</p>
    {rows.some(row => row.estimate != null) && <p>{t('estimate')} ≈{money(rows,'estimate')}</p>}
    <p>{t('metrics')}</p>
    {rows.map(row =>
      <details key={row.attempt}><summary>{row.model} · {when(row.time)}</summary>
        <p>{sessions.get(row.session)?.title}</p>
        <p>{label(row.provider)} · {label(row.kind)} · {row.estimate != null ? '≈'+money([row],'estimate') : money([row])}</p>
        {[row.input,row.output,row.cacheRead,row.cacheWrite,row.ms,row.firstToken,row.output && row.ms ? (1000*row.output/row.ms).toFixed(1) : null].map(n => n ?? '—').join(' / ')}
        <p>{row.attempt}</p></details>)}</>;
}

export function ContextEntries({ entries, selected, toggle }: {
  entries: Entry[]; selected: (row: Entry) => boolean; toggle: (row: Entry) => void;
}) {
  const sources = [
    { label: t('currentTask'), items: entries.filter(item => item.mode === 'work' && item.kind === 'input') },
    { label: t('comments'), items: entries.filter(item => item.mode === 'work' && item.kind === 'message') },
    { label: t('facts'), items: entries.filter(item => item.kind === 'result') },
    { label: t('chat'), items: entries.filter(item => item.mode === 'chat' || item.mode === 'explain' || item.mode === 'archive') },
  ];
  if (!entries.length) return null;
  return <><p>{t('sourceEntries')}</p>
    {sources.map(source => {
      const items = source.items.filter(item => item.text);
      if (!items.length) return null;
      return <details key={source.label}>
        <summary>{source.label} · {items.filter(selected).length}/{items.length}</summary>
        {items.map(item => <label key={item.id}>
          <input type="checkbox" checked={selected(item)} onChange={() => toggle(item)}/>
          <span className="min-w-0 break-words"><small>{when(item.time)} · {item.name ?? label(item.kind)}</small><br/>{item.text}</span>
        </label>)}
      </details>;
    })}
  </>;
}

export function Timeline({ entries, selected, toggle, jump, explain }: {
  entries: Entry[]; selected: string[]; toggle: (id: string) => void; jump: (id: string) => void; explain: () => void;
}) {
  return <><h3>{t('events')}</h3>{entries.length === 0 && <p>{t('nothing')}</p>}
    {entries.filter(e => ['input','message','result'].includes(e.kind) || (e.kind === 'end' && e.status !== 'ok') || (e.mode === 'jev' && e.kind === 'step')).slice(-150).reverse().map(e =>
      <div className="row log" key={e.id}>
        {e.text && <input type="checkbox" aria-label={t('range')} checked={selected.includes(e.id)} onChange={() => toggle(e.id)}/> }
        <Button variant="ghost" size="sm" onClick={() => jump(e.id)}><small>{when(e.time)} · {e.name ?? (e.kind === 'input' ? t('input') : e.model)}</small>
          <span>{e.text || label(e.status)}</span></Button></div>)}
    {selected.length > 0 && <><p>{t('explainHint')}</p><Button variant="outline" onClick={explain}>{t('manual')}</Button></>}
  </>;
}
