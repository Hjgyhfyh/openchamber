import React from 'react';
import type { MainLayout } from '@/components/layout/MainLayout';
import { Sidebar } from '@/components/layout/Sidebar';
import { SidebarTopBar } from '@/components/layout/SidebarTopBar';
import { TitlebarActions } from '@/components/layout/TitlebarActions';
import { HeaderRow, WorkspaceHeader } from '@/components/layout/WorkspaceHeader';
import { PanelRail } from '@/components/layout/PanelRail';
import { DockedPanel, PanelCard } from '@/components/layout/DockedPanel';
import { SessionSearchInput } from '@/components/session/SessionSearchInput';
import { SessionActions } from '@/components/session/sidebar/shell/SessionActions';
import { SessionSidebarContent } from '@/components/session/sidebar/shell/SessionSidebarContent';
import { ChatBody, ChatColumn, ComposerPlacement } from '@/components/chat/column/ChatColumn';
import { ComposerColumn, ComposerForm, ComposerSurface, DraftHeading } from '@/components/chat/composer/ui/ComposerForm';
import { ComposerEditor, type ComposerEditorHandle } from '@/components/chat/composer/editor/ComposerEditor';
import { StopIcon } from '@/components/icons/StopIcon';
import { Button } from '@/components/ui/button';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { useLayoutAnimationMs } from '@/hooks/useLayoutAnimationMs';
import { useCompactPanels } from './layoutBindings';
import { applyTheme, primaryColor } from './appearance';
import { afterDelay } from '../lib/timing/afterDelay';
import { onNextFrame } from '../lib/timing/onNextFrame';
import { tokens, when } from './format';
import { Icon } from '@/components/icon/Icon';
import { label, t } from '../lib/i18n/personal-ru';
import { Settings } from './Settings';
import { ContextEntries, Frame, Inspector, Meters, Costs, KnowledgePanel, Timeline } from './Panels';
import type { Action, Payload, Attachment, Block, Bridge, Entry, Mode, Note, ProviderName, Section, Session, Snapshot, State } from './types';

function read<T>(key: string, initial: T): T {
  const value = localStorage.getItem('roblox.' + key);
  return value == null ? initial : JSON.parse(value);
}
function save<T>(key: string, value: T) { localStorage.setItem('roblox.' + key, JSON.stringify(value)); }
function useLocal<T>(key: string, initial: T) {
  const [value,set] = React.useState<T>(() => read(key,initial));
  React.useEffect(() => save(key,value),[key,value]);
  return [value,set] as const;
}

function fresh(kind: Mode, profile?: string, target = ''): Session {
  return { session: crypto.randomUUID(), kind, profile, target };
}

function fileData(file: File): Promise<Attachment> {
  const type = file.type || 'text/plain';
  if (!/^(image|audio|video)\//.test(type)) return file.text().then(data => ({type:'text/plain', name:file.name, data}));
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name:file.name, type, data:String(reader.result) });
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

type Panel = 'recent'|'context'|'knowledge'|'costs'|Note['category'];
type HistorySelection = { address: string; enabled: boolean; excluded: string[]; prompt: boolean };
type Draft = { input: string; files: Attachment[]; extra: Block[]; address: string };

export function useMcpWorkspace(bridge: Bridge): React.ComponentProps<typeof MainLayout> | { loading: string } {
  const [state, setState] = React.useState<State>();
  const [notice, notify] = React.useState('');
  const [first, finish] = useLocal('wizard', true);
  const [settings, configure] = React.useState<Section|null>(first ? 'connections' : null);
  const [light, theme] = useLocal('light',false);
  const [accent, tint] = useLocal('accent', '');
  React.useLayoutEffect(() => applyTheme(light, accent), [light, accent]);
  const [side, panel] = useLocal<Panel>('side','recent');
  const [sidebarRequested, setSidebarOpen] = useLocal('sidebar', true);
  const [right, resize] = useLocal('right',310);
  const [limit, threshold] = useLocal('limit',90);
  const [current, choose] = useLocal<Session>('session', fresh('work'));
  const { session,kind } = current;
  const work = kind === 'work';
  const [workModel,pickWork] = useLocal('workModel','');
  const [chatModel,pickChat] = React.useState<string>(() => read('chatModel.' + session,''));
  const [chatProvider,change] = React.useState<ProviderName>(() => read('chatProvider.' + session,'go'));
  const [unsubmitted,remember] = useLocal<Session[]>('drafts',[]);
  React.useEffect(() => {
    save('recent.' + kind,current);
    if (!work) {
      save('chatProvider.' + session,chatProvider);
      save('chatModel.' + session,chatModel);
    }
  },[kind,current,work,session,chatProvider,chatModel]);
  const provider = work ? 'go' : chatProvider;
  const recipient = state?.providers.find(p => p.name === provider);
  const catalog = recipient?.catalog ?? [];
  const available = catalog.filter(row => !work || /deepseek/i.test(row.id));
  const model = work ? workModel || available[0]?.id || '' : chatModel;
  const address = JSON.stringify([recipient?.account,provider,model]);
  const selectedModel = available.find(item => item.id === model);
  const profile = state?.profiles.find(p => p.id === current.profile);
  const bound = state?.sessions.find(s => s.session === session);
  const targets = [...new Set(profile?.catalog?.flatMap(tool => tool.targets))];
  const dedicated = profile?.catalog?.some(item => !item.field);
  const targetValid = current.target === '@dedicated' ? dedicated : targets.includes(current.target);
  const authorized = profile?.catalog?.filter(item => item.eligible && profile.approved.includes(item.signature) &&
    (item.field ? item.targets.includes(current.target) : current.target === '@dedicated')) ?? [];
  const previousRecipient = React.useRef<{ session: string; account?: string }>(undefined);
  const [entries, history] = React.useState<Entry[]>([]);
  const [partial, stream] = React.useState<Record<string,string>>({});
  const [query, search] = React.useState('');
  const [modelSearch, findModel] = React.useState('');
  const [chatSearch, filter] = React.useState('');
  const [input, type] = React.useState<string>(() => read('input.' + session,''));
  const [files, attach] = React.useState<Attachment[]>([]);
  const [extra, include] = React.useState<Block[]>([]);
  const drafts = React.useRef(new Map<string,Draft>());
  const [selections, setSelections] = useLocal<Record<string, HistorySelection>>('historySelections', {});
  const choice = selections[session];
  const selectionForRecipient = choice?.address === address ? choice : undefined;
  const withHistory = selectionForRecipient?.enabled ?? !choice;
  const without = selectionForRecipient?.excluded ?? [];
  const conversationPrompt = selectionForRecipient?.prompt ?? false;
  function selectHistory(enabled: boolean, excluded: string[], prompt: boolean) {
    setSelections(previous => ({ ...previous, [session]: { address, enabled, excluded, prompt } }));
  }
  const [checked, mark] = React.useState<string[]>([]);
  const [notes, write] = React.useState<Note[]>(() => read('notes',[]));
  const [note, edit] = React.useState('');
  const [selection, highlight] = React.useState('');
  const [past, load] = React.useState<Entry[]>([]);
  const [snapshot, inspect] = React.useState<Snapshot>();
  const [waiting, pending] = React.useState(false);
  const [windowSize, expand] = React.useState(100);
  const [panelRequested, requestPanel] = useLocal('inspector', true);
  const [preferSidebar, prioritizeSidebar] = React.useState(true);
  const compact = useCompactPanels(right);
  const isSidebarOpen = sidebarRequested && (!compact || !panelRequested || preferSidebar);
  const shown = panelRequested && (!compact || !sidebarRequested || !preferSidebar);
  function show(open: boolean) {
    requestPanel(open);
    if (open) prioritizeSidebar(false);
  }
  const picker = React.useRef<HTMLInputElement>(null);
  const thread = React.useRef<HTMLDivElement>(null);
  const editor = React.useRef<ComposerEditorHandle>(null);
  const last = React.useRef(session);
  const activeAddress = React.useRef(address);
  React.useLayoutEffect(() => { activeAddress.current = address; }, [address]);
  const languageContext = React.useMemo(() => ({
    inputMode: 'normal' as const, knownAgentNames: new Set<string>(), confirmedMentions: new Set<string>(),
    knownSlashNames: new Set<string>(), knownSnippetTriggers: new Set<string>(),
    attachmentFilenames: files.map(file => file.name), fileIconVariant: light ? 'light' as const : 'dark' as const,
  }), [files, light]);
  const active = state?.active.includes(session);
  const act: Action = React.useCallback(<T,>(name: string, data?: Payload) => {
    const result = bridge.action<T>(name,data).then(reply => {
      if (reply.error) throw new Error(reply.error);
      return reply.value;
    });
    void result.catch(error => notify(error instanceof Error ? label(error.message) : t('offline')));
    return result;
  },[bridge]);
  const refresh = React.useCallback(async () => setState(await act<State>('state')),[act]);
  React.useEffect(() => { void refresh(); },[refresh]);
  React.useEffect(() => {
    let currentValue = true;
    void act<boolean>('safeText', JSON.stringify(notes)).then(safe => {
      if (!currentValue) return;
      if (safe) save('notes',notes);
      else notify(t('notePrivacy'));
    }).catch(() => {});
    return () => { currentValue = false; };
  },[notes,act]);
  React.useEffect(() => {
    if (notice) {
      return afterDelay(6500, () => notify(''));
    }
  },[notice]);
  React.useEffect(() => {
    if (!workModel && work && model) pickWork(model);
  },[workModel,work,model,pickWork]);
  React.useEffect(() => {
    let mounted = true;
    void act<Entry[]>('history',session).then(items => {
      if (!mounted) return;
      history(currentItems => {
        const highest = items.at(-1)?.seq ?? 0;
        return [...items, ...currentItems.filter(item => item.session === session && item.seq > highest)];
      });
      onNextFrame(() => { if (mounted && thread.current) thread.current.scrollTop = read('scroll.' + session,thread.current.scrollHeight); });
    });
    return () => { mounted = false; };
  },[session,act]);
  React.useEffect(() => {
    if (last.current !== session) { last.current = session; return; }
    const key = 'input.' + session;
    localStorage.removeItem('roblox.' + key);
    if (!input) return;
    let currentValue = true;
    void act<boolean>('safeText',input).then(safe => {
      if (!currentValue) return;
      if (safe) save(key,input);
      else notify(t('sensitive'));
    }).catch(() => {});
    return () => { currentValue = false; };
  },[session,input,act]);
  function switchTo(next: Session) {
    if (next.session === session) return;
    drafts.current.set(session,{ input,files,extra,address });
    remember(rows => {
      const remaining = rows.filter(row => row.session !== session && !state?.sessions.some(s => s.session === row.session));
      return bound || !input ? remaining : [...remaining, { ...current, title:t('draft') }];
    });
    const resume = drafts.current.get(next.session);
    choose(next);
    type(resume?.input ?? read('input.' + next.session,''));
    const dest = next.kind === 'work' ? 'go' : read<ProviderName>('chatProvider.' + next.session,'go');
    const nextModel = next.kind === 'work' ? workModel : read<string>('chatModel.' + next.session,'');
    if (next.kind === 'chat') { change(dest); pickChat(nextModel); }
    const match = JSON.stringify([state?.providers.find(p => p.name === dest)?.account,dest,nextModel]) === resume?.address;
    attach(match ? resume.files : []);
    include(match ? resume.extra : []);
    findModel(''); history([]); stream({}); mark([]); load([]); highlight(''); inspect(undefined); expand(100);
  }
  function changeProfile(id: string) {
    if (current.profile === id) return;
    if (bound || !work) switchTo(fresh('work',id));
    else choose({ ...current, profile:id, target:'' });
  }
  React.useEffect(() => bridge.listen(item => {
    if (item.kind === 'open') {
      const next = state?.sessions.find(row => row.session === item.session);
      if (next) switchTo(next);
    } else if (item.kind === 'failure') notify(label(item.status));
    else if (item.kind === 'update') setState(old => old && item.state ? { ...old, update:item.state } : old);
    else {
      if (['end','input','refresh','step'].includes(item.kind)) void refresh();
      if (item.session !== session || item.kind === 'refresh') return;
      if (item.kind === 'delta') stream(prev => ({ ...prev, [item.run]:item.text ?? '' }));
      else {
        if (item.kind === 'end' || item.kind === 'message') stream(prev => ({ ...prev, [item.run]:'' }));
        if (item.kind === 'end' && item.status !== 'ok') notify(label(item.status));
        if (item.kind === 'input' && item.mode === kind) { type(''); include([]); attach([]); }
        history(old => old.at(-1)?.seq && old.at(-1)!.seq >= item.seq ? old : [...old,item]);
      }
    }
  }));
  function part(item: Entry): Block {
    const temporarySession = item.kind === 'result' || (item.kind === 'input' && item.mode === 'explain') ? item.session : undefined;
    return { temporarySession, role:item.kind === 'message' ? 'assistant' : 'user', text:item.text ?? '', source:(item.name || item.model || item.mode) + ' · ' + item.id };
  }
  const eligible = entries.filter(row => row.provider === provider && row.model === model && row.account === recipient?.account && row.mode === kind && (row.kind === 'input' || row.kind === 'message') && row.text);
  const included = withHistory ? eligible.filter(row => !without.includes(row.id)) : [];
  const blocks = [...included.map(part),...extra];
  const packet = { session, kind, profile:current.profile, target:current.target, input, attachments:files, provider,
    model, blocks, conversationPrompt };
  const sourceVersion = React.useRef(0);
  async function forget() {
    sourceVersion.current++;
    const clear = (items: Block[]) => items.filter(item => item.temporarySession !== session);
    for (const value of drafts.current.values()) value.extra = clear(value.extra);
    include(clear); inspect(undefined); mark([]); load([]); highlight('');
    await act('forget',session);
    const entries = await act<Entry[]>('history',session);
    if (last.current === session) history(entries);
  }
  async function loadSource(id: string) {
    const version = ++sourceVersion.current;
    const source = await act<Entry[]>('history',id);
    if (last.current === session && activeAddress.current === address && version === sourceVersion.current) load(source);
  }
  function add(block: Block) {
    include(prev => [...prev.filter(b => b.source !== block.source || b.text !== block.text),block]);
    notify(t('inserted'));
  }
  function resetContext() {
    selectHistory(false, [], false); include([]); attach([]); load([]); inspect(undefined);
  }
  const previewVersion = React.useRef(0);
  async function preview(next = packet, omitted?: string) {
    if (active || waiting || !input) return;
    const generation = ++previewVersion.current;
    pending(true);
    try {
      const result = await act<Snapshot>('preview',{ ...next, model:model || '—' });
      if (last.current === session && activeAddress.current === address && generation === previewVersion.current) {
        inspect({ ...result, provider, previous:snapshot?.previous ?? snapshot?.body,
          removed:omitted ? [...snapshot?.removed ?? [],omitted] : snapshot?.removed });
      }
    }
    catch { inspect(undefined); }
    finally { pending(false); }
  }
  function exclude(kind: 'file' | 'block', index: number) {
    if (!snapshot?.fingerprint || waiting) return;
    if (active || snapshot.origins?.some(row => row.block != null && blocks[row.block]?.source !== row.source)) {
      inspect(undefined); notify(t('stale')); return;
    }
    if (kind === 'file') {
      const attachments = files.filter((_,i) => i !== index);
      attach(attachments);
      void preview({ ...packet,attachments },snapshot.origins?.find(row => row.files)?.files?.[index]);
      return;
    }
    const turn = included[index];
    if (turn) selectHistory(true,[...without,turn.id],conversationPrompt);
    else include(extra.filter((_,i) => i !== index - included.length));
    void preview({ ...packet,blocks:blocks.filter((_,i) => i !== index) },turn ? undefined : blocks[index]?.text);
  }
  async function send(confirm?: string) {
    if (!state || !input || active || waiting) return;
    if (state.prompts.review && !bound && !confirm) return preview();
    if (work && state.worker && !active) {
      const running = state.sessions.find(s => s.session === state.worker);
      if (running) { notify(t('busy')); switchTo(running); return; }
    }
    pending(true);
    try {
      await act('start',{ ...packet, confirm });
      inspect(undefined); await refresh();
    } catch { inspect(undefined); } finally { pending(false); }
  }
  async function manual(mode: 'jev'|'explain', text: string) {
    if (!text) return;
    try {
      await act('start',{ ...packet, input:text, kind:mode, provider:mode === 'jev' ? 'jev' : 'go', model:workModel,
        blocks:[], attachments:[] });
    } catch { return; }
    mark([]); highlight(''); await refresh();
  }
  React.useEffect(() => {
    if (!state) return;
    const previous = previousRecipient.current;
    if (previous?.session === session && previous.account && previous.account !== recipient?.account) {
      attach([]); include([]); inspect(undefined); load([]);
    }
    previousRecipient.current = { session, account: recipient?.account };
  },[state,recipient?.account,session]);
  function addNote(text: string, category: Note['category']) {
    if (!text.trim()) return;
    write([...notes,{ id:crypto.randomUUID(), category, text, source:session }]);
    edit(''); panel(category); show(true);
  }
  async function accept(list: File[]) {
    if (list.some(file => file.size > 16*1024*1024)) return notify(t('format'));
    try {
      const additions = await Promise.all(list.map(fileData));
      if (last.current === session && activeAddress.current === address) attach(prev => [...prev,...additions]);
    } catch { notify(t('format')); }
  }
  function openPanel(key: Panel) { panel(key); show(true); }
  function handleResize(event: React.PointerEvent) {
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = event.clientX;
    const changeWidth = (move: PointerEvent) => resize(Math.max(258, Math.min(440, right+start-move.clientX)));
    const controller = new AbortController();
    window.addEventListener('pointermove',changeWidth,{ signal:controller.signal });
    event.currentTarget.addEventListener('lostpointercapture',() => controller.abort(),{ once:true });
  }
  const duration = useLayoutAnimationMs();
  if (!state) return { loading: notice || t('waiting') };
  const sessions = [...state.sessions,...unsubmitted.filter(row => !state.sessions.some(s => s.session === row.session))].filter(row => row.kind === kind && row.title?.toLowerCase().includes(chatSearch.toLowerCase())).reverse();
  const status = !profile?.catalog ? 'offline' : !targets.length && !dedicated ? 'noClient' : !targetValid ? 'unknownClient' : 'online';
  const time = (item: Entry) => <small>{when(item.time)}</small>;
  const requestRows = entries.filter(e => e.kind === 'request');
  const lastWork = read<Session|null>('recent.work',null);
  const recent = state.worker ?? state.sessions.find(item => item.session === lastWork?.session)?.session ??
    [...state.sessions].reverse().find(item => item.kind === 'work')?.session;
  const stepCount = new Map(requestRows.map((e,i) => [e.id,i+1]));
  const receipts = new Map(entries.filter(e => e.kind === 'receipt').map(e => [e.attempt,e.status]));
  const confirmed = Object.values(state.quota.windows ?? {}).some(row => row.usedPercent >= limit);
  const groups = ['recent','context','knowledge','costs'] as const;
  const panelIcons = { recent:'history', context:'stack', knowledge:'book-marked', costs:'bar-chart' } as const;
  const togglePanel = (key: Panel) => shown && key === side ? show(false) : openPanel(key);
  const records = ['notes','tasks','memory'] as const;
  const notePanel = side === 'notes' || side === 'tasks' || side === 'memory';
  const connected = state.providers.filter(p => p.name !== 'jev' && p.connected);
  const draft = !entries.length && !bound?.archive;
  const targetName = current.target === '@dedicated' ? t('dedicated') : current.target;
  const changes = ['ready','downloading','error'].includes(state.update.status);
  const newChat = () => switchTo(fresh(kind, current.profile, current.target));
  const dialogs = <>
    {settings && <Settings state={state} initial={profile} choose={changeProfile} act={act} refresh={refresh} notify={notify}
      notice={notice} close={() => { finish(false); configure(null); }} section={settings} changeSection={configure} wizard={first}
      appearance={<><div className="row"><Button variant="chip" aria-pressed={!light} onClick={() => theme(false)}>{t('defaultDark')}</Button>
        <Button variant="chip" aria-pressed={light} onClick={() => theme(true)}>{t('light')}</Button></div>
        <label>{t('accent')}<input type="color" value={accent || primaryColor(light)} onChange={e => tint(e.target.value)}/></label>
        <label>{t('limit')}<input type="number" min={1} max={100} value={limit} onChange={e => threshold(Math.max(1,Math.min(100,Number(e.target.value))))}/></label></>}/>}
    {snapshot && <Inspector snapshot={snapshot} close={() => { previewVersion.current++; inspect(undefined); }}
      exclude={exclude} busy={waiting}
      source={work ? state.prompts.main : state.prompts.chat}
      excluded={snapshot.fingerprint ? eligible.filter(row => !withHistory || without.includes(row.id)).map(row => t('history') + ' · ' + row.text) : []}
      send={snapshot.fingerprint ? () => void send(snapshot.fingerprint) : undefined}/>}
    {notice && !settings && <button role="status" className="toast" onClick={() => notify('')}>{notice}</button>}
  </>;
  const titlebar = (
    <TitlebarActions isSidebarOpen={isSidebarOpen} toggleSidebar={() => { setSidebarOpen(!isSidebarOpen); prioritizeSidebar(true); }}
      handleNewSession={newChat} sessionsLabel={t('sidebar')} toggleHint={t('sidebar')}
      newLabel={t('newChat')} newHint={t('newChat')}/>
  );
  const sidebar = (
    <Sidebar isOpen={isSidebarOpen} isMobile={false} className="border-border" topBar={<SidebarTopBar actionsSlotRef={null}/>}>
      <SessionSidebarContent>
        <div className="select-none shrink-0 px-2.5 py-1">
          <SessionSearchInput value={chatSearch} onSearch={filter} placeholder={t('search')} quiet clearLabel={t('clearSearch')}/>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
          <h2 className="px-2 py-1 typography-ui-label text-muted-foreground">{t('pages')}</h2>
          {records.map(key => <Button variant="ghost" key={key} className="w-full justify-start font-normal aria-pressed:bg-interactive-selection"
            aria-pressed={shown && side === key} onClick={() => togglePanel(key)}>
            <Icon name={key === 'notes' ? 'sticky-note' : key === 'tasks' ? 'list-check-2' : 'book-marked'}/>{t(key)}
            <span className="ms-auto typography-micro text-muted-foreground">{notes.filter(n => n.category === key).length || ''}</span>
          </Button>)}
          <Button variant="ghost" className="w-full justify-start font-normal" onClick={() => configure('connections')}>
            <Icon name="plug-2"/>{t('connections')}
          </Button>
          <div className="mt-4 ps-2 py-1">
            <h2 className="typography-ui-label text-muted-foreground">{t('chats')}</h2>
          </div>
          <div className="flex gap-1 my-1">
            {(['work','chat'] as const).map(mode => <Button key={mode} size="sm" variant="ghost" className="flex-1 aria-pressed:bg-interactive-selection"
              aria-pressed={kind === mode} onClick={() => {
                if (kind !== mode) switchTo(read('recent.'+mode,[...state.sessions].reverse().find(s => s.kind === mode) ?? fresh(mode,mode === 'work' ? state.profiles[0]?.id : undefined)));
              }}>{t(mode)}</Button>)}
          </div>
          {work && <section className="mb-3">
            <div className="flex items-center justify-between ps-2">
              <h3 className="typography-micro text-muted-foreground">{t('profiles')}</h3>
              <Button variant="ghost" size="icon" aria-label={t('connections')} onClick={() => configure('connections')}><Icon name="plug"/></Button>
            </div>
            {!state.profiles.length && <Button variant="ghost" className="w-full justify-start" onClick={() => configure('connections')}><Icon name="add"/>{t('brand')}</Button>}
            {state.profiles.map(p => <Button variant="ghost" className="w-full justify-start aria-pressed:bg-interactive-selection" key={p.id} aria-pressed={p.id === current.profile} onClick={() => changeProfile(p.id)}>
              <span className={p.catalog ? 'mcp-dot connected':'mcp-dot'}/><span className="truncate">{p.name}</span></Button>)}
            {profile && (!profile.catalog ? <Button variant="ghost" onClick={async () => { await act('profile', { ...profile,token:undefined }); await refresh(); }}><Icon name="refresh"/>{t('check')}</Button> :
              <div className="px-1 pt-2">
                <select className={dropdownTriggerVariants({className: 'w-full truncate'})} aria-label={t('client')} value={current.target} disabled={Boolean(bound)}
                  onChange={event => choose({ ...current,target:event.target.value })}>
                  <option value="">{t('select')}</option>
                  {targets.map(target => <option value={target} key={target}>{target}</option>)}
                  {dedicated && <option value="@dedicated">{t('dedicated')}</option>}
                </select>
                {current.target === '@dedicated' && <p className="typography-meta text-muted-foreground">{t('dedicatedHint')}</p>}
                <Button size="xs" variant={authorized.length ? 'ghost' : 'default'} className="mt-1" onClick={() => configure('connections')}>
                  {authorized.length ? t('tools') + ' · ' + authorized.length : t('approveTools')}
                </Button>
              </div>)}
          </section>}
          {sessions.length > 0 && <h3 className="px-2 py-1 typography-micro text-muted-foreground">{t('history')}</h3>}
          {sessions.map(item => <button key={item.session} type="button" data-theme-part="session-row" data-session-id={item.session}
            className="flex items-center gap-2 rounded-md w-full px-2 py-1.5 text-start typography-ui-label hover:bg-interactive-hover aria-pressed:bg-interactive-selection"
            aria-pressed={item.session === session} onClick={() => switchTo(item)}>
            {state.active.includes(item.session) && <span className="mcp-dot connected"/>}
            <span className="truncate">{item.archive && t('archive') + ' · '}{item.title}
              {item.profile && <span className="block truncate typography-micro text-muted-foreground">
                {state.profiles.find(p => p.id === item.profile)?.name} · {item.target === '@dedicated' ? t('dedicated') : item.target}
              </span>}
            </span>
          </button>)}
        </div>
        <SessionActions settingsLabel={t('settings')} settingsHint={t('settings')} onOpenSettings={() => configure('connections')}
          updateLabel={t('updates')} showUpdateButton={changes} onOpenUpdate={() => configure('updates')}/>
      </SessionSidebarContent>
    </Sidebar>
  );
  const header = (
    <WorkspaceHeader>
      <HeaderRow inset="0.75rem" controlsWidth={isSidebarOpen ? '0px' : 'calc(var(--oc-titlebar-controls-width, 5.5rem) + 0.5rem)'} duration={duration}>
        <div className="app-region-no-drag flex min-w-0 flex-1 items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="truncate typography-ui-label font-medium">{work ? [profile?.name || t('brand'), targetName || t('select')].join(' · ') : t('chat')}</div>
            <div className="truncate typography-micro text-muted-foreground">{label(provider)} → {model || '—'}</div>
          </div>
          {work && <Button variant="ghost" size="xs" className="max-w-[30%]" onClick={() => configure('connections')}>
            <span className={profile?.catalog ? 'mcp-dot connected':'mcp-dot'}/><span className="truncate">{t(status)}</span>
          </Button>}
          <Meters state={state} open={() => openPanel('costs')}/>
          <Button variant="ghost" size="icon" aria-label={t('events')} aria-pressed={shown && side === 'recent'} onClick={() => togglePanel('recent')}>
            <Icon name="panel-card"/>
          </Button>
        </div>
      </HeaderRow>
    </WorkspaceHeader>
  );
  const rail = (
    <PanelRail label={t('panels')}>
      {groups.map(key => <Button key={key} variant="ghost" size="icon" aria-pressed={shown && key === side}
        className="text-muted-foreground aria-pressed:bg-interactive-selection aria-pressed:text-foreground"
        title={key === 'knowledge' ? 'RAG' : t(key)} aria-label={key === 'knowledge' ? 'RAG' : t(key)} onClick={() => togglePanel(key)}>
        <Icon name={panelIcons[key]}/>
      </Button>)}
    </PanelRail>
  );
  const rightPanel = shown && (
    <DockedPanel zone="right" isOpen size={right} style={{width:'min('+right+'px, 30vw)'}}>
      <div role="separator" aria-label={t('resizeRight')} aria-orientation="vertical"
        className="absolute inset-s-0 top-0 h-full w-[4px] cursor-col-resize hover:bg-interactive-hover" onPointerDown={handleResize}/>
      <PanelCard zone="right" isOpen gutter="mb-2 ms-2 me-1.5">
        <div className="mcp-panel flex min-h-0 flex-1 flex-col">
          <nav className="flex flex-wrap gap-0.5 px-2 pt-2">
            {groups.map(key => <Button size="xs" variant="ghost" key={key} aria-pressed={key === side} className="aria-pressed:bg-interactive-selection"
              onClick={() => openPanel(key)}>{key === 'knowledge' ? 'RAG' : t(key)}</Button>)}
          </nav>
          <div className="scroll grow panel">
            {side === 'recent' && <>
              <small>{t('status')}</small><h3>{t(active ? 'running' : work ? 'work':'chat')}</h3>
              <div className="row"><Icon name="flashlight"/><span>{model || t('model')}</span></div>
              <p>{label(provider)} · {selectedModel?.formats.join(', ') || '—'}</p>
              {!work && <p>{selectedModel?.pricing ? t('price', selectedModel.pricing) : t('tariff')}</p>}
              {work && <><div className="row"><Icon name="server"/>{profile?.name || t('brand')}</div><p>{t(status)}</p>
                <div className="row"><Icon name="computer"/>{current.target === '@dedicated' ? t('dedicated') : current.target || t('select')}</div>
                <p>{t('tools')} · {authorized.length}</p></>}
              <Timeline entries={entries} selected={checked} toggle={id => mark(checked.includes(id) ? checked.filter(item => item !== id) : [...checked,id])}
                jump={id => {
                  expand(n => Math.max(n,entries.length - entries.findIndex(item => item.id === id)));
                  onNextFrame(() => document.getElementById(id)?.scrollIntoView({ block:'center' }));
                }} explain={() => void manual('explain', entries.filter(e => checked.includes(e.id)).map(row => row.text).join('\n'))}/>
            </>}
            {side === 'costs' && <Costs state={state} session={session} act={act} refresh={refresh}/>}
            <div hidden={side !== 'knowledge'}><KnowledgePanel act={act} add={text => add({source:'Executor RAG', text, role:'user'})}
              disconnect={() => {
                const clear = (items: Block[]) => items.filter(item => item.source !== 'Executor RAG');
                for (const value of drafts.current.values()) value.extra = clear(value.extra);
                include(clear); notify(t('disconnected'));
              }}/></div>
            {side === 'context' && <>
              <h3>{t('context')}</h3>
              <Button variant="outline" size="sm" onClick={resetContext}>{t('onlyOne')}</Button>
              <label><input type="checkbox" checked={withHistory} onChange={e => selectHistory(e.target.checked, without, conversationPrompt)}/>{t('explicit')}</label>
              {!work && <label><input type="checkbox" checked={conversationPrompt} onChange={e => selectHistory(withHistory, without, e.target.checked)}/>{t('promptButton')}</label>}
              <p>{t('privacy')}</p>
              {withHistory && eligible.map(row => <label key={row.id}><input type="checkbox" checked={!without.includes(row.id)}
                onChange={e => selectHistory(withHistory, e.target.checked ? without.filter(key => key !== row.id) : [...without,row.id], conversationPrompt)}/><span className="truncate">{row.text}</span></label>)}
              <button disabled={active} onClick={() => void forget()}>{t('forget')}</button>
              <h3>{t('past')}</h3>
              {recent && !work && <Button variant="ghost" size="sm" onClick={() => void loadSource(recent)}>{t('currentWork')}</Button>}
              <select aria-label={t('past')} value={past[0]?.session ?? ''} onChange={e => void loadSource(e.target.value)}>
                <option disabled value="">{t('choose')}</option>
                {state.sessions.map(row => <option key={row.session} value={row.session}>{row.title}</option>)}</select>
              <ContextEntries entries={past} selected={row => extra.some(block => block.source === part(row).source)}
                toggle={row => {
                  const value = part(row);
                  if (extra.some(block => block.source === value.source)) include(extra.filter(block => block.source !== value.source));
                  else add(value);
                }}/>
              <h3>{t('memory')}</h3>{notes.map(row => <button key={row.id} className="full" onClick={() => add({ text:row.text,role:'user',source:t(row.category) })}>
                <Icon name="add"/><span className="truncate">{row.text}</span></button>)}
              <h3>{t('tools')}</h3>{authorized.map(item => <details key={item.name}><summary>{item.name}</summary><pre>{JSON.stringify(item.input,null,2)}</pre></details>)}
            </>}
            {notePanel && <><h3>{t(side)}</h3><textarea value={note} rows={4} placeholder={t('noteText')} onChange={e => edit(e.target.value)}/>
              <button className="surface" onClick={() => addNote(note,side)}>{t('add')}</button>
              <input placeholder={t('search')} value={query} onChange={e => search(e.target.value)}/>
              {notes.filter(row => row.category === side && row.text.toLowerCase().includes(query.toLowerCase())).map(row => <section key={row.id}>
                <textarea value={row.text} onChange={e => write(notes.map(item => item === row ? { ...item,text:e.target.value } : item))}/>
                <small>{state.sessions.find(s => s.session === row.source)?.title}</small>
                <div className="row"><button onClick={() => { type(row.text); editor.current?.focus(); }}>{t('use')}</button>
                {side !== 'tasks' && <button onClick={() => write(notes.map(item => item === row ? { ...item, category:'tasks' } : item))}>{t('makeTask')}</button>}
                <button aria-label={t('remove')} onClick={() => write(notes.filter(item => item !== row))}><Icon name="delete-bin"/></button></div></section>)}</>}
          </div>
        </div>
      </PanelCard>
    </DockedPanel>
  );
  const children = (
    <ChatColumn>
      <ChatBody>
        {confirmed && <Button variant="ghost" className="text-[var(--status-warning-text)]" onClick={() => openPanel('costs')}>{t('go')} ≥ {limit}%</Button>}
        {changes && <Button variant="outline" onClick={() => configure('updates')}>{label(state.update.status)} {state.update.percent}</Button>}
        <div className={draft ? 'hidden' : 'chat-scroll thread min-h-0 flex-1 overflow-y-auto'} ref={thread} onScroll={e => save('scroll.' + session,e.currentTarget.scrollTop)}
          onMouseUp={() => highlight(window.getSelection()?.toString() || '')}>
          <div className="chat-message-column">
              {entries.length > windowSize && <button onClick={() => expand(n => n+100)}>{t('previous')}</button>}
              {entries.slice(-windowSize).map(item => {
                const index = stepCount.get(item.id);
                if (item.kind === 'request' && index) return <button id={item.id} className="attempt" key={item.id}
                  onClick={() => item.body ? inspect({ body:item.body,attempt:item.attempt,origins:item.origins,confirmed:item.confirmed,timestamp:item.time,provider:item.provider,previous:requestRows[index-2]?.body,status:receipts.get(item.attempt) }) : notify(t('noSnapshot'))}>
                  <Icon name="search-eye"/>{item.body ? t('header',{ n:index,count:item.body.tools?.length ?? 0,tokens:tokens(item.body) }) : t('noSnapshot')} · {item.model}</button>;
                if (item.kind === 'input' || item.kind === 'message') return <article key={item.id} id={item.id} className={item.kind}>
                  <div className="row"><b>{item.mode === 'explain' ? t('explain') : item.kind === 'input' ? t('input') : item.model}</b>{time(item)}</div>
                  <div dir="auto">{item.text ?? t('missingBody')}</div></article>;
                if (item.kind === 'result' || item.kind === 'tool' && !entries.some(row => row.run === item.run && row.call === item.call && row.kind === 'result'))
                  return <details key={item.id} id={item.id}><summary>{item.name} · {label(item.status)} · {item.ms != null ? t('ms',{n:item.ms}) : when(item.time)}</summary>
                    <p>{t('from')} · {profile?.name} · {current.target} · {item.call}</p><pre>{item.text || t('missingBody')}</pre></details>;
                if (item.kind === 'step' && item.mode === 'jev' || item.kind === 'end' && item.status !== 'ok') return <p key={item.id} id={item.id} className="warning">{item.model} · {label(item.status)}</p>;
                return null;
              })}
              {Object.entries(partial).map(([id,text]) => text && <article key={id}>{text}</article>)}
            </div>
        </div>
        {bound?.archive ? <Button onClick={() => switchTo(fresh('chat'))}>{t('newChat')}</Button> :
        <ComposerPlacement centered={draft}>
          <ComposerForm onSubmit={event => event.preventDefault()}>
            {draft && <DraftHeading>{t(work ? 'emptyTitle':'cleanChat')}</DraftHeading>}
            <ComposerColumn>
              {selection && <div className="flex flex-wrap gap-1">
                <Button variant="ghost" size="sm" onClick={() => addNote(selection,'notes')}>{t('idea')}</Button>
                <Button variant="ghost" size="sm" onClick={() => void manual('explain', selection)}>{t('manual')}</Button>
                <Button variant="ghost" size="sm" onClick={() => add({ text:selection, source:t('selection'),role:'user',temporarySession:session })}>{t('range')}</Button>
              </div>}
              <div className="flex items-center justify-between gap-1 mb-1">
                <Button variant="ghost" size="sm" className="min-w-0 max-w-[52%]" onClick={() => configure('prompts')}>
                  <Icon name="chat-3"/><span className="truncate">{t('promptButton')} · {t(kind)}</span>
                </Button>
                <Button variant="ghost" size="sm" className="min-w-0 shrink truncate" disabled={!input || active || waiting} onClick={() => void preview()}>
                  <Icon name="search-eye"/><span className="truncate">{t('preview')}</span>
                </Button>
              </div>
              <ComposerSurface style={{borderRadius:'var(--radius-xl)'}} onDragOver={e => e.preventDefault()}
                onDropCapture={e => {
                  if (!e.dataTransfer.files.length) return;
                  e.preventDefault();
                  e.stopPropagation();
                  void accept(Array.from(e.dataTransfer.files));
                }}>
                {extra.length > 0 && <div className="flex flex-wrap gap-1 mx-3 mt-2">{extra.map((item,i) => <Button variant="chip" size="xs" key={i} onClick={() => include(extra.filter(b => b !== item))}>
                  {item.source}<Icon name="close"/></Button>)}</div>}
                {files.length > 0 && <div className="attachments">{files.map((file,i) => <div key={i}>
                  {file.type.startsWith('image/') ? <img alt={file.name} src={file.data}/> : file.type.startsWith('video/') ?
                    <Frame file={file} take={photo => attach(files.map(f => f === file ? photo : f))}/> :
                    file.type.startsWith('audio/') ? <audio src={file.data} controls/> : <pre>{file.data}</pre>}
                  <Button variant="ghost" size="xs" onClick={() => attach(files.filter(f => f !== file))}>{file.name}<Icon name="close"/></Button></div>)}</div>}
                <ComposerEditor key={session} ref={editor} value={input} languageContext={languageContext}
                  aria-label={t('message')} data-testid="chat-input" dataChatInput="true"
                  className="min-h-[52px] ps-3 pe-0 relative z-10 pt-4 pb-2 typography-markdown md:typography-ui-label"
                  placeholder={t(work ? 'taskPlaceholder' : 'chatPlaceholder')} editable scriptAwareWords maxLines={10} returnKeySends
                  onChange={change => type(change.value)}
                  onPaste={e => {
                    if (!e.clipboardData?.files.length) return;
                    e.preventDefault();
                    void accept(Array.from(e.clipboardData.files));
                  }}
                  onKeyDown={e => {
                    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return false;
                    e.preventDefault(); void send(); return true;
                  }}/>
                {!work && <input type="search" className="mx-3 mb-1 typography-meta" aria-label={t('findModel')} placeholder={t('findModel')} value={modelSearch}
                  onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} onChange={event => findModel(event.target.value)}/>}
                <div data-chat-input-footer="true" className="flex flex-wrap gap-x-1 gap-y-1 px-2 pb-2 items-center typography-meta">
                  <input type="file" hidden ref={picker} multiple onChange={e => { void accept(Array.from(e.target.files ?? [])); e.target.value = ''; }}/>
                  <Button size="icon" variant="ghost" aria-label={t('attach')} onClick={() => picker.current?.click()}><Icon name="attachment-2"/></Button>
                  {state.providers.find(p => p.name === 'jev')?.connected && bound && <Button size="xs" variant="ghost" disabled={!input} onClick={() => void manual('jev', input)}>JEV</Button>}
                  <div className="flex-1"/>
                  {!work && <select className="max-w-[28%] truncate" aria-label={t('provider')} value={provider} onChange={e => { const picked = connected.find(p => p.name === e.target.value); if (!picked) return; change(picked.name); pickChat(''); resetContext(); notify(t('chatChange')); }}>
                    {!connected.some(p => p.name === provider) && <option value={provider}>{label(provider)}</option>}
                    {connected.map(p => <option key={p.name} value={p.name}>{label(p.name)}</option>)}</select>}
                  <select className="model min-w-0 max-w-[38%] truncate" title={selectedModel?.formats.join(', ')} aria-label={t('model')} value={model}
                    onChange={e => { if (work) pickWork(e.target.value); else pickChat(e.target.value); resetContext(); notify(t('chatChange')); }}>
                    <option value="">{t('model')}</option>
                    {model && !selectedModel && <option value={model}>{t('missing')} · {model}</option>}
                    {available.filter(row => work || row.id === model || row.id.toLowerCase().includes(modelSearch.toLowerCase())).map(row => <option key={row.id} value={row.id}>{row.id}</option>)}</select>
                  <Button variant="ghost" size="xs" aria-pressed={shown && side === 'context'} onClick={() => togglePanel('context')}>{t('context')} · {blocks.length}</Button>
                  <button type="button" className="inline-flex size-7 items-center justify-center" disabled={!active && (!input || waiting)} aria-label={t(active ? 'stop' : 'send')}
                    onClick={() => active ? void act('stop',session) : void send()}>
                    <span className="oc-action-disc size-full" data-idle={active || !input || waiting ? '' : undefined}>
                      {active ? <StopIcon className="size-4 text-[var(--status-error)]"/> : <Icon name="arrow-up" className="size-4"/>}
                    </span>
                  </button>
                </div>
              </ComposerSurface>
            </ComposerColumn>
          </ComposerForm>
        </ComposerPlacement>}
      </ChatBody>
    </ChatColumn>
  );
  return { titlebar, sidebar, header, right:rightPanel, rail, children, settings:dialogs };
}
