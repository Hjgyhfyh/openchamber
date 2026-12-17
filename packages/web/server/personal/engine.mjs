import { z } from 'zod';
import { AI, tool } from 'engine:ai';
import { openaiCompatible } from 'engine:chat';
import { checkPolicy, digest, errorCode, fail } from './boundary.mjs';

export const routes = {
  go: 'https://opencode.ai/zen/go/v1',
  zen: 'https://opencode.ai/zen/v1',
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

export async function models(provider, key) {
  checkPolicy();
  if (!Object.hasOwn(routes, provider) || !key) fail('denied');
  const response = await fetch(routes[provider] + '/models', {
    headers: { authorization: 'Bearer ' + key }, redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Object.assign(new Error(), { status: response.status });
  const { data } = z.object({ data: z.array(z.object({
    id: z.string(), architecture: z.object({ input_modalities: z.array(z.string()) }).nullish(),
    modalities: z.object({ input: z.array(z.string()) }).nullish().catch(null),
    pricing: z.object({ prompt: z.string(), completion: z.string() }).nullish().catch(null),
  })) }).parse(await response.json());
  const result = data.filter(row => !/embedding|moderation|tts|whisper|image-gen/i.test(row.id))
    .map(row => ({
      id: row.id,
      formats: row.architecture?.input_modalities ?? row.modalities?.input ?? ['text'],
      pricing: row.pricing ? { input: row.pricing.prompt, output: row.pricing.completion } : null,
    }));
  if (!result.length) fail('empty');
  return result;
}

export function assemble({ blocks, system, input, attachments }) {
  const messages = blocks.map(({ role, text }) => ({
    role: role === 'assistant' ? 'assistant' : 'user', content: text,
  }));
  const content = [{ type: 'text', text: input }];
  for (const file of attachments) {
    if (file.type.startsWith('text/')) content.push({ type: 'text', text: file.data });
    else if (/^image\/(png|jpeg|webp|gif)$/.test(file.type) && file.data.startsWith('data:' + file.type + ';base64,')) {
      content.push({ type: 'media', media: file.data, mediaType: file.type });
    } else fail('format');
  }
  messages.push({ role: 'user', content: content.length === 1 ? input : content });
  return system ? { messages, system } : { messages };
}

export async function generate(plan, { preview, signal, send = fetch, event, clean }) {
  const { provider, model, key, bridge, target, tools, request, fingerprint } = plan;
  const seen = new Set();
  const activeCalls = new Set();
  const origins = [
    ...(request.system ? [{ source: 'instructions' }] : []),
    ...(plan.blocks ?? []).map((row, block) => ({ source:row.source, block })),
    { source:'input', files:(plan.attachments ?? []).map(row => row.name) },
  ];
  let captured, failure, attempt, firstToken, sentAt, answered = false;
  const client = AI.make({ fetch: async (input, init) => {
    if (!preview) checkPolicy();
    const req = new Request(input, init);
    const body = JSON.parse(await req.clone().text());
    for (const msg of body.messages) {
      delete msg.reasoning_content;
      delete msg.reasoning;
    }
    const snapshot = clean(body);
    if (!preview && JSON.stringify(snapshot) !== JSON.stringify(body)) fail('secret');
    if (!captured) {
      captured = { body: snapshot, origins: clean(origins), fingerprint: digest([fingerprint, snapshot]) };
      if (preview) throw new Error('preview');
      if (plan.confirm && plan.confirm !== captured.fingerprint) {
        failure = 'stale';
        fail(failure);
      }
    }
    signal.throwIfAborted();
    if (req.url !== routes[provider] + '/chat/completions') fail('url');
    const confirmed = !attempt && Boolean(plan.confirm);
    attempt = crypto.randomUUID();
    firstToken = undefined;
    sentAt = Date.now();
    event({ kind: 'request', attempt, body: snapshot, origins: clean(origins), confirmed, status: 'pending' });
    const res = await send(req, { redirect: 'error', signal: AbortSignal.any([req.signal, signal]) });
    event({ kind: 'receipt', attempt, status: res.ok ? 'sent' : 'failed', http: res.status });
    if (!res.ok) {
      failure = errorCode({ status: res.status });
      fail(failure);
    }
    return res;
  } });
  const available = tools.map(item => tool({
    name: item.name, description: item.description, input: item.input,
    execute: async (args, context) => {
      const id = context.id;
      if (seen.has(id)) fail('duplicate');
      seen.add(id);
      signal.throwIfAborted();
      const started = Date.now();
      event({ kind: 'tool', name: item.name, attempt, call: id, status: 'pending' });
      const call = bridge.call(item, target, args, signal);
      activeCalls.add(call);
      try {
        const answer = clean(await call);
        event({ kind: 'result', attempt, call: id, name: item.name, status: 'ok', ms: Date.now() - started, text: answer });
        return answer;
      } catch (error) {
        failure = signal.aborted ? 'cancel' : errorCode(error);
        event({ kind: 'result', attempt, call: id, name: item.name, status: failure, ms: Date.now() - started });
        fail(failure);
      } finally { activeCalls.delete(call); }
    },
  }));
  try {
    const engine = openaiCompatible({ baseURL: routes[provider], apiKey: key || 'preview' });
    const stream = client.loop({
      ...request, model: engine.model(model), tools: available,
      until: ({ steps }) => Boolean(failure) || steps.length >= (tools.length ? 12 : 1),
    }, { signal });
    for await (const part of stream) {
      if (part.type === 'text-delta') {
        if (part.text.trim()) answered = true;
        firstToken ??= Date.now() - sentAt;
        event({ kind: 'delta', attempt, text: part.text });
      }
      if (part.type === 'step-finish') {
        if (part.reason === 'stop' && !answered) failure ??= 'empty';
        answered = false;
        event({ kind: 'step', attempt, usage: part.usage, ms: Date.now() - sentAt, firstToken, status: part.reason });
      }
      if (part.type === 'finish' && part.reason !== 'stop') failure ??= 'incomplete';
    }
    if (failure) fail(failure);
  } catch (error) {
    if (preview && captured) return captured;
    if (signal.aborted) fail('cancel');
    fail(failure ?? errorCode(error));
  } finally {
    await Promise.allSettled(activeCalls);
    await client.dispose();
  }
}

export class Runs {
  active = new Map();

  async start(plan, callbacks) {
    const lane = plan.kind === 'work' ? 'work' : plan.session;
    if (this.active.has(lane)) fail('busy');
    const controller = new AbortController();
    this.active.set(lane, { controller, session: plan.session });
    try {
      return await generate(plan, { ...callbacks, signal: controller.signal, preview: false });
    } finally { this.active.delete(lane); }
  }

  stop(session) {
    for (const active of this.active.values()) if (active.session === session) active.controller.abort();
  }
}
