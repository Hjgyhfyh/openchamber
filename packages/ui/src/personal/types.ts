import type { z } from 'zod';
import type { Label } from '../lib/i18n/personal-ru';

export type Mode = 'work' | 'chat';
export type Tool = { name: string; input: z.infer<ReturnType<typeof z.json>>; description: string; eligible: boolean; readOnly: boolean; targets: string[]; field?: string; signature: string };
export type Profile = { name: string; id: string; url: string; catalog?: Tool[]; sse: boolean; approved: string[]; token: boolean };
export type ProviderName = 'go' | 'openai' | 'openrouter' | 'zen' | 'jev';
type Model = { id: string; formats: string[]; pricing?: { input: string; output: string } };
export type Provider = { name: ProviderName; connected: boolean; status: string; account?: string; catalog: Model[] };
export type Prompts = { main: string; enabled: boolean; commentary: string; comment: boolean; chat: string; tone: string; humor: string; explain: string; review: boolean };
export type Session = { session: string; kind: Mode; archive?: string; title?: string; profile?: string; target: string };
export type Usage = { account: string; run: string; session: string; attempt: string; kind: string; provider: string; model: string; input?: number; output?: number; cacheRead?: number; cacheWrite?: number; actual?: number; estimate?: number; time: number; ms: number; firstToken?: number };
export type Update = { status: string; percent?: number; version?: string; warning?: string };
export type State = { version: string; update: Update; secure: boolean; vaultError: boolean; providers: Provider[]; prompts: Prompts; profiles: Profile[]; sessions: Session[]; active: string[]; worker?: string; classifyText: string; costs: Usage[];
  quota: { windows?: Record<string, { usedPercent: number; resetAt: number }>; time?: number; error?: string } };
export type Body = { messages?: { role: string; content: z.infer<ReturnType<typeof z.json>> }[]; tools?: z.infer<ReturnType<typeof z.json>>[]; model?: string };
type RequestDetails = { origins?: {source: string; files?: string[]; block?: number}[]; confirmed?: boolean };
export type ExcludeSource = (kind: 'file' | 'block', index: number) => void;
export type Snapshot = RequestDetails & { attempt?: string; removed?: string[]; timestamp?: number; fingerprint?: string; body: Body; provider: string; previous?: Body; status?: string };
export type Entry = RequestDetails & { account?: string; kind: string; status: string; id: string; session: string; model: string; provider: string; mode: string; run: string; attempt?: string; name?: string; time: number; ms?: number; call?: string; text?: string; seq: number; body?: Body; state?: Update };
export type Block = { temporarySession?: string; source: string; text: string; role: 'user' | 'assistant' };
export type Attachment = { type: string; name: string; data: string };
export type Note = { id: string; text: string; source: string; category: 'notes' | 'tasks' | 'memory' };
type ConnectionInput = { provider: ProviderName; key?: string } |
  { id?: string; name: string; url: string; token?: string; sse: boolean } | { profile: string; approved?: string[] };
type TurnInput = { session: string; kind: Mode | 'explain' | 'jev'; input: string; attachments: Attachment[];
  provider: ProviderName; model: string; blocks: Block[]; target: string; profile?: string; confirm?: string };
export type Payload = string | ConnectionInput | TurnInput | Prompts;
export type Action = <T = void>(name: string, data?: Payload) => Promise<T>;
export interface Bridge {
  action: <T>(name: string, data?: Payload) => Promise<{ value: T; error?: string }>;
  listen: (callback: (event: Entry) => void) => () => void;
}
export type Controls = { state: State; act: Action; refresh: () => Promise<void>; close: () => void; notify: (message: string) => void };
export type Section = Extract<Label, 'connections' | 'prompts' | 'appearance' | 'updates'>;
