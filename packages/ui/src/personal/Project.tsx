import React from 'react';
import { Button } from '@/components/ui/button';
import { label, t } from '../lib/i18n/personal-ru';
import { when } from './format';
import type { Action, Block, Book, Fact, Route, Session } from './types';

const blank = {kind:'fact',topic:'',text:'',source:'user',confirmed:false,pinned:false} as const;
type Edit = Pick<Fact,'kind'|'topic'|'text'|'source'|'confirmed'|'pinned'> & {id?:string};

export function Memory({ session, sessions, act, extra, add, clear, revision }: {
  session:Session; sessions:Session[]; act:Action; extra:Block[]; add:(value:Block)=>void;
  clear:(id?:string)=>void; revision?:string;
}) {
  const [selected,select] = React.useState('');
  const source = session.kind==='work' ? session : sessions.find(row => row.session===selected);
  const target = source?.target, profile=source?.profile, origin=source?.session;
  const [data,set] = React.useState<Book>();
  const [project,name] = React.useState('');
  const [version,change] = React.useState('');
  const [sensitive,protect] = React.useState(false);
  const [query,search] = React.useState('');
  const [form,edit] = React.useState<Edit>(blank);
  const [card,write] = React.useState('');
  const [transfer,update] = React.useState('');
  const [failed,error] = React.useState('');
  const route:Route|undefined = React.useMemo(() => profile && target && origin ?
    {profile,target,session:origin} : undefined,[profile,target,origin]);
  React.useEffect(() => {
    let current = true;
    set(undefined); write(''); edit(blank); update('');
    if (route) void act<Book>('memoryView',route).then(book => {
      if (!current) return;
      set(book); name(book.project); change(book.version); protect(book.sensitive);
    });
    return () => {current=false;};
  },[route,act,revision]);
  function saveFile() {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(data.records.map(row => ({
      topic:row.topic,kind:row.kind,source:row.source,version:row.version,text:row.text,pinned:row.pinned,confirmed:row.confirmed,
    })),null,2)],{type:'application/json'}));
    const a = document.createElement('a');
    a.download='memory.json'; a.href=url; a.click(); URL.revokeObjectURL(url);
  }
  async function save(records:Edit[]) {
    if (!route) return;
    const book = await act<Book>('memorySave',{...route,records});
    if (form.id) clear(form.id);
    set(book); edit(blank); update(''); write('');
  }
  async function insert(item:Fact) {
    if (!route) return;
    const [block] = await act<Block[]>('memoryContext',{...route,ids:[item.id]});
    add({...block,memoryRoute:route});
  }
  const visible = data?.records.filter(row => [row.topic,row.source,row.text].join(' ').toLowerCase().includes(query.toLowerCase()))
    .sort((a,b) => Number(b.pinned)-Number(a.pinned)||b.time-a.time);
  return <section><h3>{t('scope')}</h3>
    {session.kind==='chat' && <select aria-label={t('memory')} value={selected} onChange={e => {select(e.target.value);clear();}}>
      <option value="">{t('none')}</option>
      {sessions.filter(row => row.kind==='work').map(row => <option key={row.session} value={row.session}>{row.title} · {row.target}</option>)}
    </select>}
    {!route && <p>{t('select')}</p>}
    {route && data && <>
      <input placeholder={t('projectName')} value={project} onChange={e => name(e.target.value)}/>
      <input placeholder={t('projectVersion')} value={version} onChange={e => change(e.target.value)}/>
      <label><input type="checkbox" checked={sensitive} onChange={e => protect(e.target.checked)}/>{t('sensitiveMode')}</label>
      <Button size="sm" variant="outline" disabled={!project.trim() && !sensitive} onClick={async () => {
        set(await act<Book>('memoryScope',{...route,project,version,sensitive}));
        clear(); write(''); edit(blank); update('');
      }}>{t('ownScope')}</Button>
      {!data.verified && !data.sensitive && <p>{t('identityCheck')}</p>}
      {data.verified && !data.sensitive && <>
        <p>{data.project} · {data.version} · {t('historical')}</p>
        <input placeholder={t('search')} value={query} onChange={e => search(e.target.value)}/>
        {visible?.map(row => <section key={row.id}>
          <div className="row"><b>{row.pinned && '★ '}{row.topic}</b><small>{label(row.kind)}</small></div>
          <div className="whitespace-pre-wrap">{row.text}</div>
          <small>{row.source} · {when(row.time)} · {row.version} · {t(row.confirmed?'factChecked':'hypothesis')} {row.run}</small>
          {row.stale && <p className="warning">{t('staleFact')}</p>}
          {row.conflict && <p className="warning">{t('conflict')}</p>}
          <div className="row wrap">
            <button disabled={row.stale} aria-pressed={extra.some(item => item.memory===row.id)} onClick={() =>
              extra.some(item => item.memory===row.id) ? clear(row.id) : void insert(row)}>{t('present')}</button>
            <button onClick={() => edit({id:row.id,topic:row.topic,text:row.text,kind:row.kind,source:row.source,confirmed:row.confirmed,pinned:row.pinned})}>{t('editRecord')}</button>
            <button onClick={async () => {
              set(await act<Book>('memoryRemove',{...route,id:row.id})); clear(row.id); write(''); edit(blank);
            }}>{t('remove')}</button>
          </div>
        </section>)}
        <h3>{t(form.id?'editRecord':'add')}</h3>
        <select aria-label={t('memory')} value={form.kind} onChange={e => {
          const kind = e.target.value;
          if (kind==='preference'||kind==='fact'||kind==='decision'||kind==='failedAttempt'||kind==='ideaNote') edit({...form,kind,confirmed:false});
        }}>
          {['preference','fact','decision','failedAttempt','ideaNote'].map(kind => <option key={kind} value={kind}>{label(kind)}</option>)}
        </select>
        <input placeholder={t('topic')} value={form.topic} onChange={e => edit({...form,topic:e.target.value})}/>
        <textarea value={form.text} placeholder={t('noteText')} onChange={e => edit({...form,text:e.target.value,confirmed:false})}/>
        <input placeholder={t('from')} value={form.source} onChange={e => edit({...form,source:e.target.value})}/>
        <label><input type="checkbox" checked={form.pinned} onChange={e => edit({...form,pinned:e.target.checked})}/>{t('pinned')}</label>
        <label><input type="checkbox" checked={form.confirmed} onChange={e => edit({...form,confirmed:e.target.checked})}/>{t('manualConfirm')}</label>
        <Button size="sm" disabled={!form.topic.trim() || !form.text.trim() || form.kind==='decision' && !form.confirmed}
          onClick={() => void save([form])}>{t('save')}</Button>
        <p>{t('memoryHint')}</p>
        <details><summary>{t('projectCard')}</summary>
          <button onClick={() => write([data.project,data.version,...data.records.filter(item => item.confirmed && !item.stale && !item.conflict)
            .map(row => label(row.kind)+' · '+row.topic+' — '+row.text)].join('\n'))}>{t('refresh')}</button>
          <textarea value={card} rows={5} onChange={e => write(e.target.value)}/>
          <button disabled={!card.trim()} onClick={() => add({role:'user',text:'[project card]\n'+card+'\n[/project card]',source:t('projectCard'),memoryRoute:route,cardRevision:data.cardRevision})}>{t('insertCard')}</button>
        </details>
        <details><summary>{t('importBook')} · {t('exportBook')}</summary>
          <button onClick={saveFile}>{t('exportBook')}</button>
          <input type="file" accept=".json" onChange={async e => {
            const file=e.target.files?.[0]; if (!file || file.size>2000000) return;
            update(await file.text()); error('');
          }}/>
          {transfer && <><pre>{transfer}</pre>
            <button onClick={async () => { try { const imported:Edit[]=JSON.parse(transfer);
              await save(imported.map(record => ({...record,id:undefined}))); } catch {error(t('format'));} }}>{t('importConfirm')}</button></>}
          {failed && <p>{failed}</p>}
        </details>
      </>}
    </>}
  </section>;
}

type Node = {id:string;parentId?:string;name:string};
type MapData = { nodes:Node[]; ids:string[]; complete:boolean; known:boolean };
export function ProjectMap({session,act,revision}:{session:string;act:Action;revision?:string}) {
  const [data,set] = React.useState<MapData>();
  React.useEffect(() => {
    let active=true;
    void act<MapData>('map',session).then(value => {if (active) set(value);});
    return () => {active=false;};
  },[session,act,revision]);
  const [open,toggle] = React.useState<Set<string>>(new Set());
  if (!data?.nodes.length) return <p>— · {t('mapNone')}</p>;
  const ids = new Set(data.nodes.map(row => row.id));
  const touched = new Set(data.ids);
  const children = new Map<string,Node[]>();
  for (const row of data.nodes) {
    const parent=row.parentId && ids.has(row.parentId) ? row.parentId : '';
    if (!children.has(parent)) children.set(parent,[]);
    children.get(parent)?.push(row);
  }
  const stack = [...children.get('') ?? []].reverse().map(node => ({node,depth:0}));
  const visible = [];
  while (stack.length) {
    const item = stack.pop()!;
    visible.push(item);
    if (open.has(item.node.id)) for (const child of [...children.get(item.node.id) ?? []].reverse()) stack.push({node:child,depth:item.depth+1});
  }
  const percent = 100*touched.size/ids.size;
  return <div className="project-tree">
    {data.known ? <><div>{t('mapCount',{count:touched.size,total:ids.size,percent:Number(percent.toFixed(2))})}
      {!data.complete && ' · '+t('mapPartial')}</div><progress max={100} value={percent}/></> : <p>{t('mapNone')}</p>}
    {visible.map(({node,depth}) => <button key={node.id} style={{paddingInlineStart:Math.min(depth,16)*12}}
      disabled={!children.has(node.id)} data-touched={touched.has(node.id)} aria-expanded={children.has(node.id)?open.has(node.id):undefined}
      onClick={() => {const next=new Set(open); if (!next.delete(node.id)) next.add(node.id); toggle(next);}}>
      {children.has(node.id)?open.has(node.id)?'▾':'▸':'·'} {node.name}</button>)}
  </div>;
}
