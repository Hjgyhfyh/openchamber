import React from 'react';
import { SettingsDialog } from '@/components/views/SettingsDialog';
import { DesktopSettingsColumns } from '@/components/views/DesktopSettingsColumns';
import { Button } from '@/components/ui/button';
import { Icon } from '../components/icon/Icon';
import { t, label, type Label } from '../lib/i18n/personal-ru';
import type { Controls, Profile, ProviderName, Section } from './types';

export function Modal({ title, children, close }: React.PropsWithChildren<{ title: string; close: () => void }>) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog className="oc-surface-elevated oc-panel-edge" ref={ref} aria-label={title} onCancel={close}>
    <header><h2>{title}</h2><Button variant="ghost" size="sm" aria-label={t('close')} onClick={close}><Icon name="close"/></Button></header>
    {children}
  </dialog>;
}

const descriptions = { go:'goDesc', jev:'jevDesc', openai:'openaiDesc', openrouter:'openrouterDesc', zen:'zenDesc' } satisfies Record<ProviderName,Label>;

function Connections({ openRag, state, act, refresh, close, notify, initial, choose }: Controls & {
  openRag: () => void; initial?: Profile; choose: (value: string) => void;
}) {
  const [candidates, offer] = React.useState<{ name: string; url: string }[]>([]);
  const [values, set] = React.useState<Record<string, string>>({});
  const [name, rename] = React.useState(initial?.name ?? t('brand'));
  const [url, address] = React.useState(initial?.url ?? '');
  const [legacy, sse] = React.useState(initial?.sse ?? false);
  const [mcpAuth, setMcpAuth] = React.useState<'anonymous'|'bearer'|'oauth'>(
    initial?.auth ?? (initial?.authenticated ? 'bearer' : 'oauth'));
  const [busy, checking] = React.useState(false);
  const [status, report] = React.useState<Record<string,string>>({});
  const [current, select] = React.useState(initial?.id ?? '');
  const existing = state.profiles.find(row => row.id === current);
  function change(profile?: Profile) {
    select(profile?.id ?? '');
    address(profile?.url ?? '');
    rename(profile?.name ?? t('brand'));
    sse(profile?.sse ?? false);
    setMcpAuth(profile?.auth ?? (profile?.authenticated ? 'bearer' : 'oauth'));
    set(prev => ({ ...prev, mcp: '' }));
    report({});
  }
  async function save(only?: ProviderName | 'mcp', remove = false) {
    checking(true);
    const result: Record<string,string> = {};
      async function check(key: ProviderName | 'mcp') {
      try {
        const value = remove ? '' : values[key] || undefined;
        if (key === 'mcp') {
          if (remove) {
            await act('configure', { profile: current });
            change();
            choose('');
          } else {
            const profile = await act<string>('profile', { id: current || undefined, name, url, sse: legacy,
              auth: mcpAuth, token: mcpAuth === 'bearer' ? value : undefined });
            if (current && current !== profile) notify(t('newIdentity'));
            select(profile);
            choose(profile);
            setMcpAuth(mcpAuth);
            result.mcp = 'online';
          }
        } else await act('provider', { provider: key, key: value });
        set(prev => ({ ...prev, [key]: '' }));
      } catch (error) { result[key] = error instanceof Error ? error.message : 'offline'; }
    }
    try {
      if (only) await check(only);
      else {
        const keys = state.providers.filter(p => values[p.name] || p.connected).map(p => p.name);
        await Promise.all([...keys.map(key => check(key)), ...(url ? [check('mcp')] : [])]);
      }
      report(result);
      await refresh();
      if (!only && !Object.values(result).some(code => code !== 'online')) close();
    } finally { checking(false); }
  }
  const keyField = (key: ProviderName | 'mcp', connected: boolean, actions = true) => <div className="connection-action-row">
    <label className="connection-field connection-secret"><span>{t(key === 'mcp' ? 'bearerField' : 'key')}</span>
      <input className="grow" type="password" autoComplete="new-password" spellCheck={false}
        aria-label={label(key) + ' · ' + t('key')} placeholder={connected ? t('replace') : t(key === 'mcp' ? 'bearer' : 'key')}
        value={values[key] ?? ''} onChange={event => {
          set({ ...values, [key]: event.target.value });
          if (key === 'mcp' && event.target.value) setMcpAuth('bearer');
        }}/></label>
    {actions && <Button variant="outline" type="button" disabled={busy || (!connected && !values[key] && key !== 'mcp')}
      onClick={() => void save(key)}>{t('check')}</Button>}
    {actions && connected && <Button variant="ghost" size="sm" type="button" disabled={busy} onClick={() => void save(key, true)}>{t('disconnect')}</Button>}
  </div>;
  const provider = (p: typeof state.providers[number]) => <section key={p.name}>
    <div className="row"><Icon name={p.name === 'go' ? 'flashlight' : 'chat-3'}/><b>{t(p.name)}</b>
      <small>{p.connected && '••• ' + p.account?.slice(-5)} {label(status[p.name] ?? (p.status === 'listed' ? 'checked' : p.status))}</small></div>
    <p className="connection-copy">{t(descriptions[p.name])}</p>
    {keyField(p.name, p.connected)}
  </section>;
  return <><div className="scroll form">
    <p className={state.secure ? 'muted' : 'warning'}>{t(state.secure ? 'protected' : 'sessionOnly')}</p>
    {state.vaultError && <p className="warning">{t('decrypt')}</p>}
    {state.providers.filter(p => p.name === 'go').map(provider)}
    <section className="connection-section">
      <div className="row"><Icon name="gamepad"/><b>{t('brand')}</b><small>{label(status.mcp ?? (existing?.catalog ? 'online' : ''))}</small>
        {state.profiles.length > 0 && <select className="push" value={current} onChange={e => change(state.profiles.find(p => p.id === e.target.value))}>
          <option value="">{t('addProfile')}</option>{state.profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>}</div>
      <p className="connection-copy">{t('allow')}</p>
      <div className="row">
        <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
          checking(true);
          try { offer(await act<{ name: string; url: string }[]>('remoteProfiles')); }
          catch { offer([]); } finally { checking(false); }
        }}>{t('readConfig')}</Button>
        {candidates.length > 0 && <select className="grow" aria-label={t('readConfig')} value="" onChange={event => {
          const item = candidates[Number(event.target.value)];
          change(); rename(item.name); address(item.url); offer([]);
        }}>
          <option value="" disabled>{t('choose')}</option>
          {candidates.map((item, index) => <option key={item.name} value={index}>{item.name} · {item.url}</option>)}
        </select>}
      </div>
      <div className="connection-fields">
        <label className="connection-field"><span>{t('profileName')}</span>
          <input value={name} onChange={e => rename(e.target.value)}/></label>
        <label className="connection-field"><span>{t('address')}</span>
          <input dir="ltr" type="url" disabled={Boolean(existing)} placeholder={t('address')} value={url} onChange={e => address(e.target.value)}/></label>
        <label className="connection-field connection-mode"><span>{t('authMode')}</span>
          <select value={mcpAuth} onChange={e => {
            const mode = e.target.value;
            if (mode === 'anonymous' || mode === 'bearer' || mode === 'oauth') setMcpAuth(mode);
          }}>
            <option value="oauth" disabled={legacy}>{t('oauthMode')}</option>
            <option value="anonymous">{t('anonymousMode')}</option>
            <option value="bearer">{t('bearerMode')}</option>
          </select></label>
      </div>
      {mcpAuth === 'oauth' ? <p className="connection-help">{t('oauthHint')}</p> :
        mcpAuth === 'bearer' && keyField('mcp', Boolean(existing?.token && existing?.auth === 'bearer'), false)}
      <div className="connection-action-row">
        <Button variant="outline" type="button" disabled={busy || !url || mcpAuth === 'bearer' && !values.mcp && !existing?.token}
          onClick={() => void save('mcp')}>{t(mcpAuth === 'oauth' ? 'loginOAuth' : 'check')}</Button>
        {existing && <Button variant="ghost" size="sm" type="button" disabled={busy} onClick={() => void save('mcp', true)}>{t('disconnect')}</Button>}
      </div>
      <label className="connection-checkbox"><input disabled={Boolean(existing)} type="checkbox" checked={legacy} onChange={e => {
        sse(e.target.checked);
        if (e.target.checked && mcpAuth === 'oauth') setMcpAuth('anonymous');
      }}/>{t('legacy')}</label>
      <small className="connection-help">{t('configHint')}</small>
      {existing?.catalog?.map(item => <details key={item.signature}>
        <summary><label><input type="checkbox" disabled={!item.eligible} checked={existing.approved.includes(item.signature)}
          onChange={async e => {
            const approved = e.target.checked ? [...existing.approved,item.signature] : existing.approved.filter(key => key !== item.signature);
            try { await act('configure', { profile: current, approved }); await refresh(); } catch { notify(t('busy')); }
          }}/>{item.name} {item.readOnly && <small>{t('read')}</small>}</label></summary>
        {!item.readOnly && <p className="warning">{t('unmarked')}</p>}<p>{item.description}</p><pre>{JSON.stringify(item.input,null,2)}</pre>
      </details>)}
    </section>
    <h3>{t('optional')}</h3>
    {state.providers.filter(p => p.name !== 'go').map(provider)}
    <p>{t('ragDesc')}</p>
    <Button size="sm" variant="outline" onClick={() => {close(); openRag();}}>{t('ragSelect')}</Button>
    <section className="connection-section"><Button variant="outline" disabled={busy} onClick={async () => {
      checking(true);
      try {
        const count = await act<number>('archive');
        await refresh(); notify(t('imported',{count}));
      } catch { return; } finally { checking(false); }
    }}>{t('importChats')}</Button><p>{t('importHint')}</p></section>
  </div><footer><Button variant="ghost" size="sm" disabled={busy} onClick={close}>{t('later')}</Button><Button disabled={busy}
    onClick={() => void save()}>{t(busy ? 'waiting' : 'checkSave')}</Button></footer></>;
}

function Prompts({ state, act, refresh, close, notify }: Controls) {
  const [form,set] = React.useState(state.prompts);
  const [queue,showQueue] = React.useState<{model:string;prompts:{stage:string;system:string;blocks:string}[]}>();
  React.useEffect(() => {
    let current=true;
    void act<{queue?:typeof queue}>('ragPrompts').then(row => {if (current) showQueue(row.queue);}).catch(() => {});
    return () => {current=false;};
  },[act]);
  const field = (name: 'main'|'commentary'|'chat'|'tone'|'humor'|'explain', title: Label) =>
    <section><div className="row"><b>{t(title)}</b>
      <Button variant="ghost" size="sm" onClick={() => set({ ...form, [name]: '' })}>{t('reset')}</Button></div>
      <textarea aria-label={t(title)} rows={name === 'main' ? 8 : 3} value={form[name]}
        onChange={e => set({ ...form, [name]: e.target.value })}/></section>;
  const toggle = (name: 'enabled'|'comment'|'review'|'analysisEnabled'|'jevEnabled', title: Label) => <label><input type="checkbox" checked={form[name]}
    onChange={e => set({ ...form, [name]: e.target.checked })}/>{t(title)}</label>;
  return <><div className="scroll form"><p>{t('promptsHint')}</p>{toggle('review','review')}{field('main','primary')}
    {toggle('enabled','apply')}{field('commentary','comment')}{toggle('comment','apply')}{field('chat','chat')}
    {field('tone','tone')}{field('humor','humor')}<h3>{t('explain')} · DeepSeek Go</h3>{toggle('analysisEnabled','apply')}{field('explain','explain')}
    <pre>{state.guide}{'\n'}{state.mergeGuide}</pre><p>{t('explainBlocks')}</p>
    <h3>{t('memory')} · Executor RAG</h3><p>{t('noGeneration')}</p>
    {queue && <details><summary>{t('ragEnrich')} · {queue.model}</summary><p>{t('enrichInfo')}</p>
      {queue.prompts.map(row => <section key={row.stage}><b>{row.stage}</b><pre>{row.system}</pre><pre>{row.blocks}</pre></section>)}</details>}
    <h3>{t('classification')} · TypeSafe JEV</h3>{toggle('jevEnabled','enableJev')}<p>{state.classifyText}</p><p>{t('sortHint')}</p><pre>{JSON.stringify(state.sorting,null,2)}</pre>
  </div><footer><Button variant="ghost" size="sm" onClick={close}>{t('cancelButton')}</Button><Button onClick={async () => {
    await act('prompts',form); await refresh(); notify(t('saved')); close();
  }}>{t('save')}</Button></footer></>;
}

export function Settings(props: Controls & { openRag: () => void; initial?: Profile; choose: (id: string) => void;
  notice: string; section: Section; wizard: boolean; changeSection: (tab: Section) => void; appearance: React.ReactNode }) {
  const { close, wizard, section, changeSection, state, act, notify } = props;
  const { update } = state;
  const tabs: Section[] = ['connections','prompts','appearance','updates'];
  const message = props.notice && <div role="status" className="toast">{props.notice}</div>;
  if (wizard) return (
    <Modal title={t('connections')} close={close}>
      <p className="inset">{t('startHint')}</p>
      {message}
      <Connections {...props}/>
    </Modal>
  );
  const navigation = (
    <nav className="flex flex-col p-4 gap-1">
      <h2 className="px-2 py-3 typography-ui-label font-medium">{t('settings')}</h2>
      {tabs.map(tab => <Button variant="ghost" key={tab} aria-pressed={section === tab} onClick={() => changeSection(tab)}
        className="justify-start aria-pressed:bg-interactive-selection">{t(tab)}</Button>)}
    </nav>
  );
  return (
    <SettingsDialog open onOpenChange={open => { if (!open) close(); }}>
      <div data-settings-view="true" className="relative flex h-full min-h-0 overflow-hidden bg-background">
        <DesktopSettingsColumns sidebar={navigation}>
          <div className="mcp-settings flex h-full min-h-0 flex-col">
            <header><h2>{t(section)}</h2><Button size="icon" variant="ghost" aria-label={t('close')} onClick={close}><Icon name="close"/></Button></header>
            {message}
            {section === 'connections' && <Connections {...props}/>}
            {section === 'prompts' && <Prompts {...props}/>}
            {section === 'appearance' && <div className="form">{props.appearance}</div>}
            {section === 'updates' && <div className="form"><h3>{t('version',{version:state.version})}</h3>
              <p>{label(update.status)} {update.version} {update.percent != null && update.percent + '%'} {label(update.warning ?? '')}</p>
              <div className="row"><Button variant="ghost" size="sm" onClick={() => void act('source')}>{t('source')}</Button>
                {update.status !== 'disabled' && <Button variant="outline" onClick={() => void act('check')}>{t('checkUpdate')}</Button>}
                {['checking','downloading'].includes(update.status) && <Button variant="ghost" size="sm" onClick={() => void act('cancel')}>{t('cancelButton')}</Button>}
                {update.status === 'ready' && <><Button variant="ghost" size="sm" onClick={async () => { await act('later'); notify(t('deferred')); close(); }}>{t('defer')}</Button>
                  <Button onClick={() => void act('install')}>{t('restart')}</Button></>}</div></div>}
          </div>
        </DesktopSettingsColumns>
      </div>
    </SettingsDialog>
  );
}
