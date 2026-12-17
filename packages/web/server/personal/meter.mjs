import { isString } from '../lib/shared/object-guards.ts';
import { z } from 'zod';
import { createJevClient } from '../lib/routing/jev.ts';
import { classifierEndpoint } from '../lib/routing/classifier.ts';
import { JEV_MODEL } from '../lib/routing/defaults.ts';
import { toTimestamp, toNumber } from '../lib/quota/utils/transformers.ts';
import { toUsageWindow } from '../lib/quota/utils/formatters.ts';
import { checkPolicy, errorCode, fail } from './boundary.mjs';

export const classifyText = 'Определи, требует ли запрос сведений об открытом проекте. Выбери одну категорию.';
export function classification(text) {
  return { state: { request: text }, questions: { category: { type: 'choice', instructions: classifyText,
    criteria: { project: 'Нужны сведения о проекте', other: 'Общий вопрос' } } } };
}

export async function classify(text,key,signal,event) {
  return askJev(classification(text), key, signal, event, answers => {
    const choice = answers.category?.choice;
    if (!['project','other'].includes(choice)) fail('schema');
    return choice;
  });
}

export async function askJev(payload, key, signal, event, decode) {
  checkPolicy();
  const attempt = crypto.randomUUID();
  const endpoint = classifierEndpoint('typesafe', { typesafeKey: key });
  let actual, usage;
  const client = createJevClient({ timeoutMs: 12000, lingerMs: 30000, fetchImpl: async (url, init) => {
    event({ kind: 'request', attempt, status: 'pending', body: JSON.parse(init.body), model: JEV_MODEL });
    const res = await fetch(url, { ...init, signal: AbortSignal.any([signal, init.signal]), redirect: 'error' });
    event({ kind: 'receipt', attempt, status: res.ok ? 'sent' : 'failed', http: res.status });
    if (res.ok) {
      const number = z.number().finite().nonnegative().optional();
      const receipt = z.object({ usage: z.object({ cost_usd: number, input_tokens: number, output_tokens: number }) })
        .safeParse(await res.clone().json().catch(() => null));
      if (receipt.success) {
        const totals = receipt.data.usage;
        actual = totals.cost_usd;
        usage = { inputTokens: totals.input_tokens, outputTokens: totals.output_tokens };
      }
    }
    return res;
  } });
  const started = Date.now();
  let status = 'schema';
  try {
    const { answers } = await client.ask(payload, endpoint);
    const result = decode(answers);
    status = isString(result) ? result : 'ok';
    return result;
  } catch (error) {
    status = signal.aborted ? 'cancel' : /timeout|timed out/i.test(error.message) ? 'timeout'
      : error.status ? errorCode(error) : actual != null || error instanceof SyntaxError || /no answers/.test(error.message) ? 'schema' : errorCode(error);
    fail(status);
  } finally {
    event({ kind:'step', status, ms:Date.now() - started, attempt, actual, usage, model:JEV_MODEL });
  }
}

export function estimateCost(provider, pricing, usage) {
  if (provider !== 'openrouter' || !pricing || !usage || usage.cacheReadInputTokens || usage.cacheWriteInputTokens) return;
  const { input: prompt, output: completion } = pricing;
  if (![prompt, completion].every(rate => /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(rate))) return;
  const { inputTokens, outputTokens } = usage;
  if (![inputTokens,outputTokens].every(n => Number.isSafeInteger(n) && n >= 0)) return;
  const amount = inputTokens * Number(prompt) + outputTokens * Number(completion);
  if (Number.isFinite(amount)) return amount;
}

export function quotaWindows(payload) {
  const windows = {};
  for (const [id, key] of Object.entries({ '5h': 'rolling', weekly: 'weekly', monthly: 'monthly' })) {
    const entry = payload?.usage?.[key];
    if (!entry) continue;
    const resetAt = toTimestamp(entry.resetsAt);
    const used = toNumber(entry.percent);
    if (resetAt !== null && used !== null) windows[id] = toUsageWindow({
      usedPercent: Math.min(100, Math.max(0, used)), resetAt, windowSeconds: null,
    });
  }
  if (!Object.keys(windows).length) fail('schema');
  return windows;
}

export class Quota {
  constructor(profile) { this.profile = profile; }
  state() { return this.profile.get('quota:' + this.profile.account('go'), {}); }
  refresh() {
    checkPolicy();
    const account = this.profile.account('go');
    if (!account || this.until > Date.now() && this.account === account) return this.pending;
    this.account = account;
    this.until = Date.now() + 30000;
    this.pending = this.read(account);
    return this.pending;
  }
  async read(account) {
    const name = 'quota:' + account;
    try {
      const response = await fetch('https://opencode.ai/zen/go/v1/usage', {
        headers: { Authorization: 'Bearer ' + this.profile.secrets.get('go'), 'x-opencode-session': 'openchamber-usage' },
        redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      if (response.status === 429) this.until = Date.now() + Math.max(60, Number(response.headers.get('retry-after')) || 60) * 1000;
      if (!response.ok) throw Object.assign(new Error(), { status: response.status });
      this.profile.set(name, { windows: quotaWindows(await response.json()), time: Date.now() });
    } catch (error) {
      this.profile.set(name, { ...this.profile.get(name, {}), error: errorCode(error) });
    }
  }
}
