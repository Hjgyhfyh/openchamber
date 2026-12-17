import { isString, isPlainObject } from '../lib/shared/object-guards.ts';
import { createHash } from 'node:crypto';
import { isEnterpriseMode } from '../lib/enterprise-mode.ts';

export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const fail = code => { throw Object.assign(new Error(code), { personalCode: code }); };
export function checkPolicy() {
  if (isEnterpriseMode()) fail('policy');
}

export function endpoint(raw) {
  let url;
  try { url = new URL(raw); } catch { fail('url'); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) fail('url');
  if (url.username || url.password || url.search || url.hash) fail('url');
  return url;
}

export function errorCode(error) {
  for (let e = error; e; e = e.cause) {
    if (e.name === 'ZodError') return 'schema';
    if (e.personalCode) return e.personalCode;
    if ([401, 403].includes(e.status ?? e.code)) return 'denied';
    if ((e.status ?? e.code) === 429) return 'rate';
    if (e.name === 'AbortError') return 'cancel';
    if (e.name === 'TimeoutError') return 'timeout';
  }
  return 'offline';
}

export function redact(value, secrets) {
  const clean = text => {
    for (const secret of secrets) if (secret) text = text.replaceAll(secret, '[•••]');
    return text.replace(/\b(bearer|basic)\s+[\w.+=\/-]+/gi, '$1 [•••]')
      .replace(/\b(token|password|api[_-]?key|secret|cookie|authorization)\b(?!["']\s*:\s*"\[•••\]")["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\n,}]+)/gi, '$1: [•••]');
  };
  if (isString(value)) return clean(value);
  if (Array.isArray(value)) return value.map(item => redact(item, secrets));
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [clean(key), /^(authorization|cookie|set-cookie|token|password|api[_-]?key|secret)$/i.test(key) ? '[•••]' : redact(item, secrets)]));
  return value;
}
