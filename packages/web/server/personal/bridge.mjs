import { parse } from 'jsonc-parser/lib/esm/main.js';
import { isPlainObject, isString } from '../lib/shared/object-guards.ts';
import { Client, StreamableHTTPClientTransport, SSEClientTransport } from 'engine:mcp';
import { checkPolicy, digest, endpoint, fail, redact } from './boundary.mjs';

export function remoteProfiles(text, store) {
  const errors = [];
  const config = parse(text, errors, { allowTrailingComma: true });
  if (errors.length || !isPlainObject(config?.mcp)) fail('schema');
  const profiles = [];
  for (const [name, server] of Object.entries(config.mcp)) {
    if (server?.type !== 'remote' || !isString(server.url) || server.enabled === false ||
        !name || name.length > 512 || server.url.length > 512 || /[{}]/.test(server.url)) continue;
    try {
      const row = { name, url: endpoint(server.url).href };
      if (digest(row) === digest(store.clean(row))) profiles.push(row);
    } catch { continue; }
  }
  if (!profiles.length) fail('noRemote');
  return profiles;
}

const targetKey = /^(client|target|device|instance|studio)[_-]?(id|name)?$/i;
function describe(def) {
  const fields = Object.entries(def.inputSchema.properties ?? {}).filter(([key]) => targetKey.test(key));
  const [field, schema] = fields[0] ?? [];
  const targets = (schema?.enum ?? schema?.oneOf?.map(option => option.const) ?? [])
    .filter(value => isString(value) && value);
  return {
    name: def.name, description: def.description ?? '', input: def.inputSchema,
    field, targets, signature: digest(def),
    eligible: fields.length <= 1 && def.annotations?.destructiveHint !== true &&
      def.annotations?.readOnlyHint !== false && /^[a-zA-Z0-9_-]{1,64}$/.test(def.name),
    readOnly: def.annotations?.readOnlyHint === true,
  };
}

export function bindTools(catalog, target, approved) {
  return catalog.filter(item => item.eligible && approved.includes(item.signature)).flatMap(item => {
    if (!item.field) return target === '@dedicated' ? [item] : [];
    if (!target || target === '@dedicated' || !item.targets.includes(target)) return [];
    const key = item.field;
    return [{ ...item, input: { ...item.input, properties: {
      ...item.input.properties, [key]: { ...item.input.properties[key], enum: [target] },
    }, required: [...new Set([...(item.input.required ?? []), key])] } }];
  });
}

export async function connect(profile, token, changed) {
  checkPolicy();
  const url = endpoint(profile.url);
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  const guardedFetch = async (input, init) => {
    checkPolicy();
    const destination = new URL(input instanceof Request ? input.url : input);
    if (destination.origin !== url.origin) fail('url');
    const response = await fetch(input, { ...init, redirect: 'error' });
    if ([401,403].includes(response.status)) fail('denied');
    return response;
  };
  const opts = { requestInit: { headers }, fetch: guardedFetch };
  const transport = profile.sse ? new SSEClientTransport(url, opts) : new StreamableHTTPClientTransport(url, opts);
  let live = false;
  const invalidate = () => {
    if (!live) return;
    live = false;
    changed();
  };
  const client = new Client({ name: 'openchamber-roblox', version: '1.0.0' }, {
    listChanged: { tools: { onChanged: invalidate } },
  });
  client.onclose = invalidate;
  client.onerror = invalidate;
  async function list() {
    const { tools } = await client.listTools(undefined, { timeout: 10000, cache: 'no-store' });
    if (new Set(tools.map(item => item.name)).size !== tools.length) fail('schema');
    return tools.map(describe);
  }
  try {
    await client.connect(transport, { timeout: 10000 });
    const catalog = await list();
    live = true;
    return {
      catalog,
      close() { live = false; return client.close(); },
      async call(item, target, input, signal, observe) {
        checkPolicy();
        if (!live) fail('lost');
        const latest = await list().catch(() => { invalidate(); fail('lost'); });
        if (!live || !latest.some(candidate => candidate.signature === item.signature)) {
          invalidate();
          fail('lost');
        }
        signal.throwIfAborted();
        const args = { ...input };
        if (item.field) {
          if (!item.targets.includes(target) || (Object.hasOwn(args, item.field) && args[item.field] !== target)) fail('lost');
          args[item.field] = target;
        } else if (target !== '@dedicated') fail('lost');
        const result = await client.callTool({ name: item.name, arguments: args }, { signal, timeout: 30000 });
        if (!live) fail('lost');
        const text = result.structuredContent ? JSON.stringify(redact(result.structuredContent, [])) :
          result.content.filter(part => part.type === 'text').map(part => {
            try { return JSON.stringify(redact(JSON.parse(part.text), [])); }
            catch { return redact(part.text, []); }
          }).join('\n');
        if (result.isError) throw Object.assign(new Error('tool'), { personalCode:'tool',detail:text });
        if (!text.trim()) fail('empty');
        if (result.structuredContent) observe?.(result.structuredContent);
        return text;
      },
    };
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
}
