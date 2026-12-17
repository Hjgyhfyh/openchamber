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
import { ContextEntries, Frame, Inspector, Meters, Costs } from './Panels';
import { reference, foldRows, part, fileData } from './context';
import { KnowledgePanel } from './KnowledgePanel';
import type { RagSettings, Evidence, Job } from './types';
import { Memory, ProjectMap } from './Project';
import { Compare, ComparisonLine, FilterOptions } from './Filters';
import type { Approval, FilterSettings } from './types';
import { Why } from './Why';
import type { SelectionInput } from './types';
import { Timeline, ToolEvidence } from './Trace';
import { AnalysisPanel } from './AnalysisPanel';
import type { Action, Explanation, Payload, Attachment, Block, Bridge, Entry, Mode, Note, ProviderName, Section, Session, Snapshot, State } from './types';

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

type Panel = 'projectMap'|'recent'|'context'|'knowledge'|'costs'|Note['category'];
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
  const [historyCount, reveal] = React.useState(100);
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
  const [ragOptions,setRag] = useLocal<Record<string,RagSettings>>('ragOptions',{});
  const rag = ragOptions[session] ?? {mode:'off',profile:'fast'};
  const [autoEvidence,present] = React.useState<Evidence>();
  const [job,progress] = React.useState<Job>();
  const ragVersion = React.useRef(0);
  const [approval,approve] = React.useState<Approval>();
  const [compare,compareStep] = React.useState<Entry>();
  const [markers,annotate] = useLocal<Record<string,import('./types').Mark>>('markers',{});
  const [stage,setStage] = React.useState('');
  const [filterPrefs,setFilter] = React.useState<FilterSettings>();
  const [review,setReview] = React.useState<Explanation>();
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
    void act<FilterSettings>('filterPrefs',session).then(prefs => { if (mounted) setFilter(prefs); });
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
    if (side==='projectMap' && next.kind==='chat') panel('recent');
    choose(next);
    type(resume?.input ?? read('input.' + next.session,''));
    const dest = next.kind === 'work' ? 'go' : read<ProviderName>('chatProvider.' + next.session,'go');
    const nextModel = next.kind === 'work' ? workModel : read<string>('chatModel.' + next.session,'');
    if (next.kind === 'chat') { change(dest); pickChat(nextModel); }
    const match = JSON.stringify([state?.providers.find(p => p.name === dest)?.account,dest,nextModel]) === resume?.address;
    attach(match ? resume.files : []);
    include(match ? resume.extra : []);
    ragVersion.current++; present(undefined);
    approve(undefined); compareStep(undefined); setStage(''); setFilter(undefined);
    findModel(''); history([]); stream({}); mark([]); setReview(undefined); load([]); highlight(''); inspect(undefined); expand(100); reveal(100);
  }
  function changeRoute(next: Session) {
    clearRag(false); include([]); load([]); setReview(undefined); sourceVersion.current++; choose(next);
  }
  function changeProfile(id: string) {
    if (current.profile === id) return;
    if (bound || !work) switchTo(fresh('work',id));
    else { changeRoute({ ...current, profile:id, target:'' }); }
  }
  React.useEffect(() => bridge.listen(item => {
    if (item.kind==='knowledge') { progress(item.job); return; }
    if (item.kind === 'review' || item.kind === 'reviewDone') {
      void refresh();
      if (item.session !== session) return;
      approve(item.review); compareStep(undefined); setStage('');
      if (item.review) { openPanel('context'); onNextFrame(() => document.querySelector('.comparison')?.scrollIntoView()); }
      return;
    }
    if (item.kind === 'filtering') { if (item.session === session) setStage(item.stage ?? ''); return; }
    if (item.kind === 'open') {
      const next = state?.sessions.find(row => row.session === item.session);
      if (next) switchTo(next);
    } else if (item.kind === 'failure') notify(label(item.status));
    else if (item.kind === 'update') setState(old => old && item.state ? { ...old, update:item.state } : old);
    else {
      if (['end','input','refresh','step','request'].includes(item.kind)) void refresh();
      if (item.session !== session || item.kind === 'refresh') return;
      if (item.kind === 'request' || item.kind === 'end') setStage('');
      if (item.kind === 'delta') stream(prev => ({ ...prev, [item.run]:item.text ?? '' }));
      else {
        if (item.kind === 'end' || item.kind === 'message') stream(prev => ({ ...prev, [item.run]:'' }));
        if (item.kind === 'end' && item.status !== 'ok' && item.mode !== 'explain') notify(label(item.status));
        if (item.kind === 'input' && item.mode === kind) { type(''); include(rows => rows.filter(row => row.pinned)); attach([]); }
        history(old => old.at(-1)?.seq && old.at(-1)!.seq >= item.seq ? old : [...old,item]);
      }
    }
  }));
  const eligible = React.useMemo(() => entries.filter(row => row.provider === provider && row.model === model && row.account === recipient?.account && row.mode === kind && (row.kind === 'input' || row.kind === 'message') && row.text),[entries,provider,model,recipient?.account,kind]);
  const included = withHistory ? eligible.filter(row => !without.includes(row.id)) : [];
  const blocks = [...included.map(part),...extra];
  const packet = { session, kind, profile:current.profile, target:current.target, input, attachments:files, provider,
    model, blocks, conversationPrompt };
  const sourceVersion = React.useRef(0);
  async function forget() {
    sourceVersion.current++;
    const clear = (items: Block[]) => items.filter(item => item.temporarySession !== session);
    for (const value of drafts.current.values()) value.extra = clear(value.extra);
    include(clear); compareStep(undefined); inspect(undefined); mark([]); setReview(undefined); load([]); highlight('');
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
    include(prev => [...prev.filter(b => b.text!==block.text || !b.rag && b.source!==block.source),block]);
    notify(t('inserted'));
  }
  function clearRag(all:boolean) {
    ragVersion.current++;
    const clean = (items:Block[]) => items.filter(item => !item.rag && item.source!=='Executor RAG');
    if (all) for (const draft of drafts.current.values()) draft.extra=clean(draft.extra);
    include(clean); inspect(undefined); present(undefined);
  }
  function clearAutomatic() {
    ragVersion.current++; previewVersion.current++; present(undefined); include(rows => rows.filter(row => !row.automatic));
  }
  function editInput(value:string) {
    if (input!==value) clearAutomatic();
    type(value);
  }
  function saveRag(value:RagSettings) {
    if (value.mode==='off' || rag.profile!==value.profile) clearRag(false);
    else if (value.mode!==rag.mode) clearAutomatic();
    setRag(prev => ({...prev,[session]:value}));
  }
  async function enrich(next:typeof packet) {
    if (rag.mode!=='auto' || next.blocks.some(row => row.rag)) return next;
    const generation = ragVersion.current;
    const result = await act<Evidence>('search',{query:next.input,profile:rag.profile,automatic:true}).catch(() => undefined);
    if (generation!==ragVersion.current || last.current!==session || address!==activeAddress.current) throw new Error('stale');
    present(result);
    if (!result?.context) { notify(t(result ? 'nothing':'ragFail')); return next; }
    const block={...reference(result),automatic:true};
    return {...next,blocks:[...next.blocks,block]};
  }
  function resetContext() {
    saveRag({mode:'off',profile:rag.profile});
    selectHistory(false, [], false); include([]); attach([]); load([]); inspect(undefined);
  }
  const previewVersion = React.useRef(0);
  async function preview(next = packet, omitted?: string) {
    if (active || waiting || !input) return;
    const generation = ++previewVersion.current;
    pending(true);
    try {
      const ready=omitted ? next : await enrich(next);
      if (ready!==next) include(prev => [...prev,...ready.blocks.slice(next.blocks.length)]);
      const result = await act<Snapshot>('preview',{ ...ready, model:model || '—' });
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
    else {
      include(extra.filter((_,i) => i !== index - included.length));
      if (blocks[index]?.rag) setRag(prev => ({...prev,[session]:{...rag,mode:'manual'}}));
    }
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
      const ready=confirm ? packet : await enrich(packet);
      await act('start',{ ...ready, confirm });
      inspect(undefined); await refresh();
    } catch { inspect(undefined); } finally { pending(false); }
  }
  function jump(id:string) {
    const row = entries.find(e => e.id === id);
    if (!row) return notify(t('unavailable'));
    const target = row.kind === 'tool' ? entries.find(e => e.kind === 'result' && e.call === row.call && e.run === row.run) ?? row : row;
    const parent=hiddenRows.has(id) ? [...folded].find(([,ids]) => ids.includes(id))?.[0] : undefined;
    const first=parent ? entries.find(e => e.id===parent) : target;
    expand(n => Math.max(n,entries.length-entries.indexOf(first ?? target)));
    onNextFrame(() => {
      const element=document.getElementById(target.id);
      if (!element) return notify(t('unavailable'));
      const details=element.closest('details');
      if (details) details.open=true;
      element.scrollIntoView({block:'center'});
    });
  }
  async function explain(ids:string[],excerpt?:string,additions?:SelectionInput['additions'],omit?:string[]) {
    const version = sourceVersion.current;
    const plan = await act<Explanation>('explainPreview',{session,ids,excerpt,model:workModel,limit:5,additions,omit});
    if (last.current !== session || sourceVersion.current !== version) return;
    setReview({...plan,additions,excerpt}); openPanel('recent');
    onNextFrame(() => document.querySelector('.analysis')?.scrollIntoView({block:'start'}));
  }
  function discuss(text:string) {
    const next = fresh('chat');
    const chosen = state?.providers.find(p => p.name === 'go')?.catalog.find(m => m.id === workModel);
    if (chosen) save('chatModel.' + next.session,chosen.id);
    switchTo(next);
    include([{source:t('chosenData'),text,role:'user',temporarySession:session}]);
    openPanel('context');
  }
  async function manual(mode: 'jev', text: string) {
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
    const changeWidth = (move: PointerEvent) => resize(Math.max(258, Math.min(740, right+start-move.clientX)));
    const controller = new AbortController();
    window.addEventListener('pointermove',changeWidth,{ signal:controller.signal });
    event.currentTarget.addEventListener('lostpointercapture',() => controller.abort(),{ once:true });
  }
  const timelineRows=React.useMemo(()=>entries.map(row => markers[row.id] ? {...row,mark:markers[row.id]}:row),[entries,markers]);
  const {folded,hiddenRows}=React.useMemo(()=>foldRows(entries,Boolean(filterPrefs?.fold)),[entries,filterPrefs?.fold]);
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
  const checking = approval ?? state.reviews.find(row => row.session === session);
  const comparison = checking?.comparison ?? compare?.comparison;
  function inspectStep(item:Entry) {
    const index=stepCount.get(item.id) ?? 0;
    if (!item.body) return notify(t('noSnapshot'));
    inspect({ body:item.body,attempt:item.attempt,comparison:item.comparison,instructions:item.instructions,
      origins:item.origins,confirmed:item.confirmed,timestamp:item.time,provider:item.provider,previous:requestRows[index-2]?.body,status:receipts.get(item.attempt) });
  }
  function showChanges(item:Entry) {
    compareStep(item); openPanel('context'); onNextFrame(() => document.querySelector('.comparison')?.scrollIntoView());
  }
  const groups = work ? ['recent','context','knowledge','projectMap','costs'] as const : ['recent','context','knowledge','costs'] as const;
  const lastResult = entries.filter(row => row.mode==='work' && ['input','result'].includes(row.kind)).at(-1);
  const panelIcons = { recent:'history', context:'stack', knowledge:'book-marked', projectMap:'list-check-2', costs:'bar-chart' } as const;
  const togglePanel = (key: Panel) => shown && key === side ? show(false) : openPanel(key);
  const records = ['notes','tasks','memory'] as const;
  const notePanel = side === 'notes' || side === 'tasks' || side === 'memory';
  const connected = state.providers.filter(p => p.name !== 'jev' && p.connected);
  const draft = !entries.length && !bound?.archive;
  const targetName = current.target === '@dedicated' ? t('dedicated') : current.target;
  const changes = ['ready','downloading','error'].includes(state.update.status);
  const newChat = () => switchTo(fresh(kind, current.profile, current.target));
  const dialogs = <>
    {settings && <Settings openRag={() => openPanel('knowledge')} state={state} initial={profile} choose={changeProfile} act={act} refresh={refresh} notify={notify}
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
                  onChange={event => changeRoute({ ...current,target:event.target.value })}>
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
    <DockedPanel zone="right" isOpen size={right} style={{width:'min('+right+'px, 52vw)'}}>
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
              {state.explaining.includes(session) && <div className="row">{t('explain')}<Button variant="outline" onClick={() => void act('explainStop',session)}>{t('stop')}</Button></div>}
              {review && <AnalysisPanel key={review.fingerprint} plan={review} state={state} act={act} refresh={refresh} entries={entries}
                set={setReview} jump={jump} note={text => addNote(text,'notes')} discuss={discuss}/>}
              {entries.some(row => row.mode === 'explain' && row.kind === 'message') && <details>
                <summary>{t('analysisLink')}</summary>
                {entries.filter(row => row.mode === 'explain' && row.kind === 'message').map(row => <section key={row.id}>
                  <small>{when(row.time)} · {row.model}</small><pre>{row.text ?? t('missingBody')}</pre>
                  {row.text && <button onClick={() => discuss(row.text ?? '')}>{t('discuss')}</button>}
                </section>)}</details>}
              <Timeline key={session} entries={timelineRows}
                act={act} jev={Boolean(filterPrefs?.enabled && state.prompts.jevEnabled)}
                annotate={async (id,value) => {
                  if (!await act<boolean>('safeText',value.reason)) return notify(t('secret'));
                  annotate(prev => ({...prev,[id]:value}));
                }} selected={checked} mark={mark} jump={jump} explain={() => void explain(checked)}/>
            </>}
            {side === 'projectMap' && work && <ProjectMap key={session} session={session} act={act} revision={lastResult?.id}/>}
            {side === 'memory' && <Memory key={JSON.stringify([session,current.profile,current.target])} session={current} sessions={state.sessions} act={act} extra={extra} add={add}
              revision={lastResult?.id} clear={id => {
                const remaining = (list:Block[]) => list.filter(item => item.source!==t('projectCard') && !(item.memory && (!id || id===item.memory)));
                for (const draft of drafts.current.values()) draft.extra=remaining(draft.extra);
                include(remaining); inspect(undefined); setReview(undefined);
              }}/>}
            {side === 'costs' && <Costs state={state} session={session} act={act} refresh={refresh}/>}
            {side==='knowledge' && <KnowledgePanel key={session} act={act} add={add} job={job} settings={rag} save={saveRag}
              automatic={autoEvidence} disconnect={() => clearRag(true)}/>}
            {side === 'context' && <>
              {comparison && <Compare key={checking?.token ?? compare?.id} session={session} comparison={comparison} approval={checking}
                act={act} jump={jump} close={() => { approve(undefined); compareStep(undefined); }}/>}
              {work && filterPrefs && <FilterOptions settings={filterPrefs} enabled={state.prompts.jevEnabled}
                save={settings => { void act('filterSave',{session,settings}).then(() => { if (last.current===session) setFilter(settings); }); }}/>}
              {autoEvidence && <p>Executor RAG · {autoEvidence.profile} · {autoEvidence.trace} · {autoEvidence.ms} ms</p>}
              <h3>{t('context')}</h3>
              <Button variant="outline" size="sm" onClick={resetContext}>{t('onlyOne')}</Button>
              <label><input type="checkbox" checked={withHistory} onChange={e => selectHistory(e.target.checked, without, conversationPrompt)}/>{t('explicit')}</label>
              {!work && <label><input type="checkbox" checked={conversationPrompt} onChange={e => selectHistory(withHistory, without, e.target.checked)}/>{t('promptButton')}</label>}
              <p>{t('privacy')}</p>
              {withHistory && eligible.length>historyCount && <button onClick={() => reveal(n=>n+100)}>{t('previous')}</button>}
              {withHistory && eligible.slice(-historyCount).map(row => <label key={row.id}><input type="checkbox" checked={!without.includes(row.id)}
                onChange={e => selectHistory(withHistory, e.target.checked ? without.filter(key => key !== row.id) : [...without,row.id], conversationPrompt)}/><span className="truncate">{row.text}</span></label>)}
              <button disabled={active || state.explaining.includes(session)} onClick={() => void forget()}>{t('forget')}</button>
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
              <Button variant="ghost" size="sm" onClick={() => openPanel('memory')}>{t('memory')} · {extra.filter(row => row.memory).length}</Button>
              <h3>{t('notes')}</h3>{notes.filter(row => row.category!=='memory' || row.source===session).map(row => <button key={row.id} className="full" onClick={() => add({ text:row.text,role:'user',source:t(row.category) })}>
                <Icon name="add"/><span className="truncate">{row.text}</span></button>)}
              <h3>{t('tools')}</h3>{authorized.map(item => <details key={item.name}><summary>{item.name}</summary><pre>{JSON.stringify(item.input,null,2)}</pre></details>)}
            </>}
            {notePanel && <>{side!=='memory' && <><h3>{t(side)}</h3><textarea value={note} rows={4} placeholder={t('noteText')} onChange={e => edit(e.target.value)}/>
              <button className="surface" onClick={() => addNote(note,side)}>{t('add')}</button>
              <input placeholder={t('search')} value={query} onChange={e => search(e.target.value)}/></>}
              {notes.filter(row => row.category === side && (side!=='memory' || row.source===session) && row.text.toLowerCase().includes(query.toLowerCase())).map(row => <section key={row.id}>
                <textarea value={row.text} onChange={e => write(notes.map(item => item === row ? { ...item,text:e.target.value } : item))}/>
                <small>{state.sessions.find(s => s.session === row.source)?.title}</small>
                <div className="row"><button onClick={() => { editInput(row.text); editor.current?.focus(); }}>{t('use')}</button>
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
                if (item.mode === 'explain') return null;
                const index = stepCount.get(item.id);
                if (item.kind === 'request' && index) return <div key={item.id}><button id={item.id} className="attempt"
                  onClick={() => inspectStep(item)}>
                  <Icon name="search-eye"/>{item.body ? t('header',{ n:index,count:item.body.tools?.length ?? 0,tokens:tokens(item.body) }) : t('noSnapshot')} · {item.model}</button>
                  {item.comparison && <ComparisonLine comparison={item.comparison} open={() => showChanges(item)}/>}</div>;
                if (hiddenRows.has(item.id)) return null;
                if (item.kind === 'input' || item.kind === 'message') return <article key={item.id} id={item.id} className={item.kind}>
                  <div className="row"><b>{item.kind === 'input' ? t('input') : item.model}</b>{time(item)}{markers[item.id] && <small className={markers[item.id].type}>● {label(markers[item.id].type)} · {markers[item.id].priority}</small>}</div>
                  <div dir="auto">{item.text ?? t('missingBody')}</div>
                  {item.mode==='work' && item.kind==='message' && <Why answer={item} entries={entries} jump={jump} inspect={inspectStep}
                    compare={showChanges} discuss={discuss} note={text => addNote(text,'notes')} cost={state.costs.find(row => row.attempt===item.attempt)}
                    replay={(ids,additions,omit) => void explain(ids,undefined,additions,omit)}/>}
                  {folded.has(item.id) && <details><summary>{t('folded')} · {folded.get(item.id)?.length}</summary>
                    {folded.get(item.id)?.map(id => <p key={id} id={id}>{when(entries.find(e => e.id===id)?.time)} · {id} · {item.text}</p>)}</details>}
                </article>;
                if (item.kind === 'result' || item.kind === 'tool' && !entries.some(row => row.run === item.run && row.call === item.call && row.kind === 'result'))
                  return <ToolEvidence key={item.id} entries={entries} result={item}/>;
                if (item.kind==='end' && item.status==='ok') return <div key={item.id} id={item.id}/>;
                if (item.kind === 'step' && item.mode === 'jev' || item.kind === 'end' && item.status !== 'ok') return <p key={item.id} id={item.id} className="warning">{item.model} · {label(item.status)}</p>;
                return null;
              })}
              {stage && <p role="status">JEV · {label(stage)}</p>}
              {checking && <Button variant="outline" onClick={() => openPanel('context')}>{t('pendingReview')}</Button>}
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
                <Button variant="ghost" size="sm" onClick={() => void explain([],selection)}>{t('manual')}</Button>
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
                {extra.length > 0 && <div className="flex flex-wrap gap-1 mx-3 mt-2">{extra.map((item,i) => <Button variant="chip" size="xs" key={i} onClick={() => {
                  if (item.rag && rag.mode==='auto') saveRag({...rag,mode:'manual'});
                  include(extra.filter(b => b !== item));
                }}>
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
                  onChange={change => editInput(change.value)}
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
                  {state.prompts.jevEnabled && state.providers.find(p => p.name === 'jev')?.connected && bound && <Button size="xs" variant="ghost" disabled={!input} onClick={() => void manual('jev', input)}>JEV</Button>}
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
