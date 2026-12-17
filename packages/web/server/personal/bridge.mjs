import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { parse } from 'jsonc-parser/lib/esm/main.js';
import { isPlainObject, isString } from '../lib/shared/object-guards.ts';
import { auth as mcpAuth, Client, StreamableHTTPClientTransport, SSEClientTransport } from 'engine:mcp';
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

const isLoopbackHost = host => ['localhost', '127.0.0.1', '[::1]'].includes(host);
const isLoopbackAddress = address => address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
const oauthCallbackPath = '/oauth/callback';
const oauthTimeout = 5 * 60 * 1000;

function oauthUrl(value) {
  let url;
  try { url = new URL(value); } catch { fail('url'); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.hostname))) fail('url');
  if (url.username || url.password || url.hash) fail('url');
  return url;
}

function oauthRecord(value) {
  if (!value) return { version: 1, clients: {}, tokens: {} };
  try {
    const record = JSON.parse(value);
    if (record?.version !== 1 || !isPlainObject(record.clients) || !isPlainObject(record.tokens) ||
        record.port != null && (!Number.isInteger(record.port) || record.port < 1024 || record.port > 65535)) fail('denied');
    return record;
  } catch (error) {
    if (error?.personalCode) throw error;
    fail('denied');
  }
}

function oauthFetch(serverUrl) {
  const allowedOrigins = new Set([new URL(serverUrl).origin]);
  const allow = value => {
    let url;
    try { url = new URL(value); } catch { fail('url'); }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.hostname))) fail('url');
    if (url.username || url.password) fail('url');
    allowedOrigins.add(url.origin);
  };
  return async (input, init) => {
    checkPolicy();
    const destination = oauthUrl(input instanceof Request ? input.url : input);
    if (!allowedOrigins.has(destination.origin)) fail('url');
    const response = await fetch(input, { ...init, redirect: 'error' });
    if (response.ok && /json/i.test(response.headers.get('content-type') ?? '')) {
      const metadata = await response.clone().json().catch(() => undefined);
      if (destination.pathname.includes('/.well-known/oauth-protected-resource') && isPlainObject(metadata)) {
        const servers = Array.isArray(metadata.authorization_servers) ? metadata.authorization_servers :
          isString(metadata.authorization_server) ? [metadata.authorization_server] : [];
        for (const issuer of servers) if (isString(issuer)) allow(issuer);
      } else if (isPlainObject(metadata) && isString(metadata.issuer)) {
        allow(metadata.issuer);
        for (const key of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint',
          'pushed_authorization_request_endpoint', 'revocation_endpoint', 'jwks_uri']) {
          if (isString(metadata[key])) allow(metadata[key]);
        }
      }
    }
    return response;
  };
}

export function createOAuthProvider(profile, saved, openExternal, persist) {
  const url = endpoint(profile.url);
  if (!(openExternal instanceof Function)) fail('denied');
  const record = oauthRecord(saved);
  const fetchFn = oauthFetch(url);
  let server, port = record.port, pending, expectedState, verifier;
  const recordValue = () => JSON.stringify(record);
  const save = async () => { await persist(recordValue()); };
  const callbackUrl = () => `http://127.0.0.1:${port}${oauthCallbackPath}`;
  const closeListener = async () => {
    if (!server?.listening) { server = undefined; return; }
    const current = server;
    server = undefined;
    await new Promise(resolve => {
      current.close(() => resolve());
      current.closeIdleConnections?.();
    });
  };
  const ensureListener = async () => {
    if (server?.listening) return;
    if (server) { server = undefined; }
    const listener = createServer((request, response) => {
      const address = listener.address();
      const redirect = callbackUrl();
      const local = isLoopbackAddress(request.socket.remoteAddress);
      if (!local || request.method !== 'GET' || request.headers.host !== `127.0.0.1:${address.port}`) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
      const incoming = new URL(request.url ?? '/', redirect);
      if (incoming.pathname !== oauthCallbackPath || !pending) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
      const state = incoming.searchParams.get('state');
      if (!state || state !== pending.state) {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('Authorization response rejected.');
        return;
      }
      const error = incoming.searchParams.get('error');
      if (error) {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('Authorization was not completed. Return to OpenChamber.');
        pending.reject(Object.assign(new Error('oauthDenied'), { personalCode: 'denied' }));
        return;
      }
      const code = incoming.searchParams.get('code');
      const issuer = incoming.searchParams.get('iss') ?? undefined;
      if (!code || code.length > 8192 || issuer && issuer.length > 2048) {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('Authorization response rejected.');
        pending.reject(Object.assign(new Error('oauthCode'), { personalCode: 'denied' }));
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" })
        .end('<!doctype html><meta charset="utf-8"><title>OpenChamber</title><p>Вход завершён. Вернитесь в OpenChamber.</p>');
      const finish = pending.resolve;
      pending = undefined;
      expectedState = undefined;
      finish({ code, issuer });
    });
    server = listener;
    await new Promise((resolve, reject) => {
      const onError = error => { listener.removeListener('listening', onListen); reject(error); };
      const onListen = () => { listener.removeListener('error', onError); resolve(); };
      listener.once('error', onError);
      listener.once('listening', onListen);
      listener.listen(port ?? 0, '127.0.0.1');
    }).catch(error => {
      server = undefined;
      if (error?.code === 'EADDRINUSE' || error?.code === 'EACCES') fail('oauthPort');
      throw error;
    });
    const actual = listener.address();
    if (!actual || isString(actual)) fail('oauthPort');
    if (port == null) {
      port = actual.port;
      record.port = port;
      await save();
    } else if (actual.port !== port) fail('oauthPort');
  };
  const latest = rows => {
    const key = record.currentIssuer;
    if (key && rows[key]) return rows[key];
    const issuers = Object.keys(rows);
    return issuers.length ? rows[issuers.at(-1)] : undefined;
  };
  const provider = {
    get redirectUrl() { return callbackUrl(); },
    get clientMetadata() {
      return { client_name: 'OpenChamber Roblox', application_type: 'native', redirect_uris: [callbackUrl()],
        token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
    },
    state() {
      expectedState = randomBytes(32).toString('base64url');
      return expectedState;
    },
    clientInformation(context) {
      if (context?.issuer) return record.clients[context.issuer];
      return record.clients[record.currentIssuer] ?? latest(record.clients);
    },
    async saveClientInformation(information, context) {
      const issuer = context?.issuer ?? information.issuer ?? record.currentIssuer;
      if (!issuer) fail('schema');
      record.currentIssuer = issuer;
      record.clients[issuer] = information;
      await save();
    },
    tokens(context) {
      if (context?.issuer) return record.tokens[context.issuer];
      return record.tokens[record.currentIssuer] ?? latest(record.tokens);
    },
    async saveTokens(tokens, context) {
      const issuer = context?.issuer ?? tokens.issuer ?? record.currentIssuer;
      if (!issuer) fail('schema');
      record.currentIssuer = issuer;
      record.tokens[issuer] = tokens;
      await save();
    },
    async saveCodeVerifier(value) { verifier = value; },
    async codeVerifier() { if (!verifier) fail('denied'); return verifier; },
    discoveryState() { return record.discovery; },
    async saveDiscoveryState(value) { record.discovery = value; await save(); },
    async redirectToAuthorization(authorizationUrl) {
      const authorization = oauthUrl(authorizationUrl);
      const redirect = authorization.searchParams.get('redirect_uri');
      const state = authorization.searchParams.get('state');
      if (redirect !== callbackUrl() || !state || state !== expectedState) fail('denied');
      await ensureListener();
      if (pending) fail('busy');
      let attempt;
      const callback = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (pending === attempt) pending = undefined;
          reject(Object.assign(new Error('oauthTimeout'), { personalCode: 'oauthTimeout' }));
        }, oauthTimeout);
        timer.unref?.();
        attempt = { state, timer, resolve: value => { clearTimeout(timer); resolve(value); },
          reject: error => { clearTimeout(timer); reject(error); } };
        pending = attempt;
      });
      void callback.catch(() => {});
      try {
        await openExternal(authorization.href);
        const { code, issuer } = await callback;
        const result = await mcpAuth(provider, { serverUrl: url, authorizationCode: code, iss: issuer, fetchFn });
        if (result !== 'AUTHORIZED') fail('denied');
        verifier = undefined;
      } finally {
        if (pending?.state === state) { clearTimeout(pending.timer); pending = undefined; }
        await closeListener();
      }
    },
  };

  return {
    provider,
    async prepare() { await ensureListener(); },
    async close() {
      const attempt = pending;
      pending = undefined;
      expectedState = undefined;
      verifier = undefined;
      if (attempt) attempt.reject(Object.assign(new Error('oauthCancelled'), { personalCode: 'denied' }));
      await closeListener();
    },
    fetch: fetchFn,
    saved() { return recordValue(); },
    async authorize() {
      await ensureListener();
      try {
        const result = await mcpAuth(provider, { serverUrl: url, fetchFn });
        if (result === 'REDIRECT' && !provider.tokens()) fail('denied');
        if (!provider.tokens()) fail('denied');
        return recordValue();
      } finally { await closeListener(); }
    },
  };
}

export async function connect(profile, token, changed, oauthProvider) {
  checkPolicy();
  const url = endpoint(profile.url);
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  const guardedFetch = async (input, init) => {
    checkPolicy();
    const destination = new URL(input instanceof Request ? input.url : input);
    if (destination.origin !== url.origin) fail('url');
    const response = await fetch(input, { ...init, redirect: 'error' });
    if (!oauthProvider && [401,403].includes(response.status)) fail('denied');
    return response;
  };
  const opts = oauthProvider ? { authProvider: oauthProvider, fetch: guardedFetch } : { requestInit: { headers }, fetch: guardedFetch };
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
