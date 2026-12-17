import type { z } from 'zod';
import type { Label } from '../lib/i18n/personal-ru';

export type Mode = 'work' | 'chat';
export type Tool = { name: string; input: z.infer<ReturnType<typeof z.json>>; description: string; eligible: boolean; readOnly: boolean; targets: string[]; field?: string; signature: string };
export type Profile = { name: string; id: string; url: string; catalog?: Tool[]; sse: boolean; auth?: 'anonymous'|'bearer'|'oauth'; authenticated?: boolean; approved: string[]; token: boolean };
export type ProviderName = 'go' | 'openai' | 'openrouter' | 'zen' | 'jev';
type Model = { id: string; formats: string[]; pricing?: { input: string; output: string } };
export type Provider = { name: ProviderName; connected: boolean; status: string; account?: string; catalog: Model[] };
export type Prompts = { main: string; enabled: boolean; commentary: string; comment: boolean; chat: string; tone: string; humor: string; explain: string; review: boolean; analysisEnabled:boolean; jevEnabled:boolean };
export type Session = { session: string; kind: Mode; archive?: string; title?: string; profile?: string; target: string };
export type Usage = { account: string; run: string; session: string; attempt: string; kind: string; provider: string; model: string; input?: number; output?: number; cacheRead?: number; cacheWrite?: number; actual?: number; estimate?: number; time: number; ms: number; firstToken?: number };
export type Update = { status: string; percent?: number; version?: string; warning?: string };
export type FilterSettings = { mode:'show'|'review'|'auto'; enabled:boolean; fold:boolean; budget:number };
export type FilterRow = { index:number; id:string; seq?:number; time?:number; source:string; role:string; text:string;
  safe:boolean; reason:string; first?:string; count?:number; label?:string; basis?:string; proposed:boolean; removed?:boolean; repeated?:boolean;
  sent?:{id:string;text:string} };
export type Comparison = {rows:FilterRow[]; mode:FilterSettings['mode']; matches?:boolean; fold:boolean;
  receipt?:{attempt?:string;ms?:number;actual?:number;version?:string;cached?:boolean;error?:string} };
export type Approval = {token:string;session:string;comparison:Comparison};
export type RagSettings = {mode:'off'|'manual'|'auto';profile:'fast'|'balanced'|'maximum'};
export type Evidence = {context:string;query:string;profile:string;requested:string;trace?:string;version:string;reason:string;ms:number;fallback:boolean;cached?:boolean;
  stages:{stage:string;ts:string}[]; results:{source:string;title:string;text:string;position:number;score?:number;ranks?:unknown;claims?:unknown;reasons?:string[];evidence?:string}[]};
export type Job = {status:string;source?:string;done:number;total:number;log:{id:string;error?:string;fetched?:number;skipped?:number;failed?:number}[]};
export type RagOperation = {role:string;action:string;repo:string} | {sources:string[]}|{github:string}|{enrich:true;model:string;version:string}|{embed:true};
export type State = { reviews:Approval[]; sorting:z.infer<ReturnType<typeof z.json>>; version: string; update: Update; secure: boolean; vaultError: boolean; providers: Provider[]; prompts: Prompts; profiles: Profile[]; sessions: Session[]; active: string[]; worker?: string; classifyText: string; guide:string; mergeGuide:string; explaining:string[]; costs: Usage[];
  quota: { windows?: Record<string, { usedPercent: number; resetAt: number }>; time?: number; error?: string } };
export type Body = { messages?: { role: string; tool_call_id?:string; content: z.infer<ReturnType<typeof z.json>> }[]; tools?: z.infer<ReturnType<typeof z.json>>[]; model?: string };
type RequestDetails = { instructions?:string; comparison?:Comparison; origins?: {source: string; files?: string[]; block?: number}[]; confirmed?: boolean };
export type ExcludeSource = (kind: 'file' | 'block', index: number) => void;
export type Snapshot = RequestDetails & { attempt?: string; removed?: string[]; timestamp?: number; fingerprint?: string; body: Body; provider: string; previous?: Body; status?: string };
export type Mark = { priority?:number; type:'observed'|'attention'|'blocked'; reason:string };
export type Entry = RequestDetails & { job?:Job; mark?:Mark; revision?:string; verified?:boolean; stage?:string; review?:Approval; token?:string; account?: string; kind: string; status: string; id: string; session: string; model: string; provider: string; mode: string; run: string; attempt?: string; name?: string; time: number; ms?: number; call?: string; args?:z.infer<ReturnType<typeof z.json>>; description?:string; references?:string[]; text?: string; seq: number; body?: Body; state?: Update };
export type Route = {session:string;profile:string;target:string};
export type Fact = { id:string; kind:'preference'|'fact'|'decision'|'failedAttempt'|'ideaNote'; topic:string; text:string;
  time:number; source:string; confirmed:boolean; pinned:boolean; stale:boolean; conflict:boolean; version:string; run?:string };
export type Book = {cardRevision:string;project:string;version:string;verified:boolean;scopeId?:string;sensitive:boolean;records:Fact[]};
export type Block = { cardRevision?:string; automatic?:boolean; rag?:boolean; pinned?:boolean; memory?:string; memoryRoute?:Route; event?:string; temporarySession?: string; source: string; text: string; role: 'user' | 'assistant' };
export type Attachment = { type: string; name: string; data: string };
export type Note = { id: string; text: string; source: string; category: 'notes' | 'tasks' | 'memory' };
type ConnectionInput = { provider: ProviderName; key?: string } |
  { id?: string; name: string; url: string; token?: string; sse: boolean; auth?: 'anonymous'|'bearer'|'oauth' } | { profile: string; approved?: string[] };
type TurnInput = { session: string; kind: Mode | 'explain' | 'jev'; input: string; attachments: Attachment[];
  provider: ProviderName; model: string; blocks: Block[]; target: string; profile?: string; confirm?: string };
export type SelectionInput = { session:string; ids:string[]; excerpt?:string; model:string; limit:number; confirm?:string;
  additions?:{source:'memory'|'rag';text:string}[]; omit?:string[] };
export type Explanation = SelectionInput & { parts:string[]; context:string; system:string; available:boolean; callsNeeded:number;
  merge:string; incomplete:string[]; gaps:string[]; fingerprint:string; sequences:number[] };
export type Payload = RagOperation | {query:string;profile:string;automatic?:boolean} | (Route & {project?:string;version?:string;sensitive?:boolean;id?:string;ids?:string[];records?:Array<Pick<Fact, "kind"|"topic"|"text"|"source"|"confirmed"|"pinned">>}) | {session:string;settings:FilterSettings} | {session:string;ids:string[];confirm?:string} |
  {token:string;action:'apply'|'skip'|'cancel';keep:string[];pin:string[]} | SelectionInput | string | ConnectionInput | TurnInput | Prompts;
export type Action = <T = void>(name: string, data?: Payload) => Promise<T>;
export interface Bridge {
  action: <T>(name: string, data?: Payload) => Promise<{ value: T; error?: string }>;
  listen: (callback: (event: Entry) => void) => () => void;
}
export type Controls = { state: State; act: Action; refresh: () => Promise<void>; close: () => void; notify: (message: string) => void };
export type Section = Extract<Label, 'connections' | 'prompts' | 'appearance' | 'updates'>;
