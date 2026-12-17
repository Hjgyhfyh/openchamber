import React from 'react';
import { Button } from '@/components/ui/button';
import { label, t } from '../lib/i18n/personal-ru';
import type { Action, Entry, Explanation, SelectionInput, State } from './types';

type Outcome = { summary:string; status:string; run:string; answers:string[] };

export function AnalysisPanel({ plan, state, entries, act, refresh, set, jump, note, discuss }: {
  plan:Explanation; state:State; entries:Entry[]; act:Action; refresh:()=>Promise<void>;
  set:(value?:Explanation)=>void; jump:(id:string)=>void; note:(text:string)=>void; discuss:(text:string)=>void;
}) {
  const [busy,working] = React.useState(false);
  const [result,display] = React.useState<Outcome>();
  const [limit,cap] = React.useState(plan.limit);
  const [failed,error] = React.useState('');
  const input:SelectionInput = { session:plan.session, ids:plan.ids, model:plan.model, excerpt:plan.excerpt,
    additions:plan.additions, omit:plan.omit, limit };
  const costs = state.costs.filter(row => row.run === result?.run);
  const text = plan.parts.join('\n\n');
  const bytes = new TextEncoder().encode(text+plan.system+plan.context).length;
  const selected=new Set(plan.ids);
  const rows = new Map(entries.filter(row => selected.has(row.id)).map(row => [row.seq,row]));
  const summary = result?.summary ?? '';
  const charged = costs.filter(row => row.actual != null);
  const send = async () => {
    working(true); error('');
    try {
      if (limit !== plan.limit) { set({...await act<Explanation>('explainPreview',input),additions:plan.additions,excerpt:plan.excerpt}); return; }
      display(await act<Outcome>('explainSend',{...input, confirm:plan.fingerprint}));
    } catch (reason) { error(reason instanceof Error ? reason.message : 'offline'); }
    finally { working(false); await refresh(); }
  };
  return <section className="analysis">
    <div className="row"><b>{t('explain')}</b><Button variant="ghost" size="xs" className="push" disabled={busy} onClick={() => set()}>{t('close')}</Button></div>
    <p>Go · {plan.model || t('model')} · {t('sizes',{ bytes,tokens:Math.ceil(bytes/3) })}</p>
    <p>{t('callsEstimate')} · {plan.callsNeeded} · {t('tariff')}</p>
    <p>{plan.context ? t('explainHint') : t('excludedReview')}</p>
    {plan.additions?.length || plan.omit?.length ? <p>{t('differentContext')} · +{plan.additions?.length ?? 0} / −{plan.omit?.length ?? 0}</p> : null}
    {plan.incomplete.length > 0 && <p className="warning">{t('incompleteCall')} · {plan.incomplete.length}</p>}
    {plan.gaps.length > 0 && <p className="warning">{t('unavailable')} · {plan.gaps.length}</p>}
    <details open={!result}><summary>{t('instructions')}</summary><p>{plan.system} {plan.merge}</p></details>
    <details open={!result}><summary>{t('chosenData')} · {plan.ids.length || 1}</summary>
      {plan.context && <pre>{plan.context}</pre>}
      <pre className="scroll max-h-56">{text}</pre></details>
    {plan.callsNeeded > 1 && <label>{t('maxCalls')}<input type="number" min={1} max={9} value={limit}
      onChange={event => cap(Math.min(9,Math.max(1,+event.target.value)))}/></label>}
    {plan.callsNeeded>limit && <p className="warning">{t('overLimit')}</p>}
    {!plan.available && <p className="warning">{t('missing')}</p>}
    {failed && <p className="warning">{label(failed)}</p>}
    <div className="row wrap">
      <Button size="sm" disabled={busy || state.explaining.includes(plan.session) || !plan.available || plan.callsNeeded>limit} onClick={() => void send()}>
          {limit !== plan.limit ? t('refresh') : result ? t('nextReview') : t('sendReview')}</Button>
      <Button size="sm" variant="ghost" onClick={() => discuss(text)}>{t('discuss')} · {t('chosenData')}</Button>
    </div>
    {result && <>
      <h3>{t('summary')}</h3>
      {result.status !== 'ok' && <p className="warning">{t('partialSummary')} · {label(result.status)}</p>}
      <div className="whitespace-pre-wrap">{summary.split(/(\[#\d+\])/).map((token,i) => {
        const row = rows.get(Number(token.slice(2,-1)));
        return row ? <button key={i} onClick={() => jump(row.id)}>{token}</button> : token;
      })}</div>
      {plan.ids.length>0 && !Array.from(rows.keys()).some(n => summary.includes('[#'+n+']')) && <p className="warning">{t('noCites')}</p>}
      <details><summary>{t('details')}</summary>
        {costs.map(row => <p key={row.attempt}>{row.attempt} · {row.ms ?? '—'} ms · {row.output && row.ms ? (1000*row.output/row.ms).toFixed(1) : '—'} tok/s</p>)}
        <p>{t('costs')} · {charged.length ? '$'+charged.reduce((v,row) => v+(row.actual ?? 0),0) : '—'}</p>
        {result.answers.map((answer,i) => <pre key={i}>{answer}</pre>)}
      </details>
      <div className="row wrap"><button onClick={() => note(summary)}>{t('idea')}</button>
        <button onClick={() => discuss(summary)}>{t('discuss')} · {t('summary')}</button></div>
    </>}
  </section>;
}
