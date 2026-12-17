import React from 'react';
import { Button } from '@/components/ui/button';
import { label, t } from '../lib/i18n/personal-ru';
import type { Action, Approval, Comparison, FilterSettings, FilterRow } from './types';

export function FilterOptions({ settings, save, enabled }: {
  settings:FilterSettings; save:(settings:FilterSettings)=>void; enabled:boolean;
}) {
  return <section><h3>JEV · {t('filterModel')}</h3>
    <label><input type="checkbox" checked={settings.fold} onChange={e => save({...settings,fold:e.target.checked})}/>{t('fold')}</label>
    <p>{t('sortHint')}</p>
    {!enabled && <p className="warning">{t('featureOff')}</p>}
    <fieldset disabled={!enabled}>
      <label><input type="checkbox" checked={settings.enabled} onChange={e => save({...settings,enabled:e.target.checked})}/>{t('optIn')}</label>
      <select aria-label={t('filterModel')} value={settings.mode} onChange={e => {
        const mode = e.target.value;
        if (mode==='show'||mode==='review'||mode==='auto') save({...settings,mode});
      }}>
        <option value="show">{t('show')}</option><option value="review">{t('reviewMode')}</option><option value="auto">{t('auto')}</option>
      </select>
      <p>{t('autoHint')}</p>
      <label>{t('budgetJev')}<input type="number" min={0} max={100} value={settings.budget}
        onChange={e => save({...settings,budget:Math.max(0,Math.min(100,Math.floor(+e.target.value)))})}/></label>
    </fieldset>
  </section>;
}

const volume = (rows:FilterRow[]) => Math.ceil(rows.reduce((n,row) => n+row.text.length,0)/3);
export function ComparisonLine({ comparison, open }: {comparison:Comparison;open:()=>void}) {
  const count = comparison.rows.filter(row => row.removed);
  const items = count.length ? count : comparison.rows.filter(row => row.proposed);
  const restored = comparison.rows.filter(row => row.reason==='restored').length;
  return <button className="attempt full" onClick={open}>
    JEV · {t(count.length ? 'reviewApplied':'reviewProposed')} {items.length}/{comparison.rows.length} · ≈{volume(items)} {restored ? ' · '+t('restored')+' '+restored : ''} · {t('diff')}
    {comparison.receipt?.error && ' · '+label(comparison.receipt.error)}
  </button>;
}

export function Compare({ comparison,approval,act,jump,session,close }: {
  comparison:Comparison; approval?:Approval; act:Action; jump:(id:string)=>void; session:string; close:()=>void;
}) {
  const [query,search] = React.useState('');
  const [only,filter] = React.useState(Boolean(approval));
  const [keep,restore] = React.useState<string[]>([]);
  const [pin,retain] = React.useState<string[]>([]);
  const [busy,working] = React.useState(false);
  const [focus,show] = React.useState(-1);
  const {rows,receipt} = comparison;
  const selected = rows.filter(row => row.proposed);
  const remove = (row:FilterRow) => approval ? row.proposed && !keep.includes(row.id) && !pin.includes(row.id) : row.removed;
  const changes = rows.filter(row => (!only || row.proposed || row.reason==='restored') &&
    [row.text,row.id,row.source].join(' ').toLowerCase().includes(query.toLowerCase()));
  const diffs = changes.filter(row => row.proposed);
  const move = (offset:number) => {
    const n = (focus<0 && offset<0 ? diffs.length-1 : (focus+diffs.length+offset)%diffs.length);
    show(n);
    document.getElementById('change-'+diffs[n].index)?.scrollIntoView({block:'center'});
  };
  const submit = async (action:'apply'|'skip'|'cancel') => {
    if (!approval) return;
    working(true);
    try { await act('reviewDecision',{action,token:approval.token,keep,pin}); close(); }
    finally { working(false); }
  };
  const delta = rows.filter(remove);
  return <section className="comparison">
    <div className="row"><b>{t('compareContext')}</b>
      {!approval && <button className="push" onClick={close}>{t('close')}</button>}
    </div>
    <p>{t('modelRequest')} · {volume(rows)} → ≈{volume(rows)-volume(delta)} · {delta.length}/{rows.length}</p>
    {approval ? <p className="warning">{t('reviewPause')}</p> : <p>{t(comparison.matches ? 'verifiedRequest':'differentRequest')}</p>}
    {receipt && <small>{receipt.attempt} · {receipt.ms ?? '—'} ms · {receipt.cached ? t('cached') : receipt.actual!=null ? '$'+receipt.actual : t('noCost')}
      {receipt.error && ' · '+label(receipt.error)}</small>}
    {approval && <div className="row wrap">
      <Button size="sm" disabled={busy} onClick={() => void submit('apply')}>{t('continueNow')}</Button>
      <button disabled={busy} onClick={() => restore(selected.map(row => row.id))}>{t('restoreAll')}</button>
      <button disabled={busy} onClick={() => void submit('skip')}>{t('skipFilter')}</button>
      <button disabled={busy} onClick={() => void submit('cancel')}>{t('cancelSend')}</button>
    </div>}
    <input type="search" placeholder={t('search')} value={query} onChange={e => search(e.target.value)}/>
    <div className="row wrap"><label><input type="checkbox" checked={only} onChange={e => filter(e.target.checked)}/>{t('changedOnly')}</label>
      <button disabled={!diffs.length} onClick={() => move(-1)}>↑ {t('previousDiff')}</button>
      <button disabled={!diffs.length} onClick={() => move(1)}>↓ {t('nextDiff')}</button></div>
    {!changes.length && <p>{t('noDifferences')}</p>}
    {changes.map(row => <section id={'change-'+row.index} key={row.index}>
      <small>{label(row.role)} {row.source!==row.role && ' · '+row.source} · {row.id} {row.time && new Date(row.time).toLocaleTimeString('ru-RU')}</small>
      <div className="compare-row">
        <pre className="before">{row.text}</pre>
        <pre className={remove(row) ? 'removed':'kept'}>{remove(row) ?
          '− '+t(approval ? 'reviewProposed':'reviewApplied') : row.text}</pre>
      </div>
      {(row.proposed || row.safe) && <b className={remove(row)?'warning':'added'}>
        {keep.includes(row.id) || pin.includes(row.id) ? '↩ '+t('restored') : '· '+label(row.reason)} · ≈{volume([row])}
      </b>}
      {row.repeated && <p>{t('repeated')}</p>}
      <details><summary>{t('details')}</summary>
        <b>{t('viewOriginal')}</b><pre>{row.text}</pre>
        <p>JEV · {row.sent ? JSON.stringify(row.sent) : '—'}</p>
        <p>{t('sentLabel')} · {label(row.label ?? '—')} {row.basis}</p>
        <p>{t('localRule')} · {label(row.reason)} {row.first} {row.count && '×'+row.count}</p>
        {row.seq && <button onClick={() => jump(row.id)}>#{row.seq} · {t('linkEvent')}</button>}
      </details>
      {row.proposed && approval && <div className="row wrap">
        <button aria-pressed={keep.includes(row.id)} onClick={() => restore(keep.includes(row.id)?keep.filter(id => id!==row.id):[...keep,row.id])}>{t('restorePiece')}</button>
        <button aria-pressed={pin.includes(row.id)} onClick={() => retain(pin.includes(row.id)?pin.filter(id => id!==row.id):[...pin,row.id])}>{t('alwaysKeep')}</button>
      </div>}
      {!approval && row.removed && <button disabled={pin.includes(row.id)} onClick={async () => {
        await act('keepNext',{session,ids:[row.id]}); retain([...pin,row.id]);
      }}>{t(pin.includes(row.id)?'restored':'restoreNext')}</button>}
    </section>)}
  </section>;
}
