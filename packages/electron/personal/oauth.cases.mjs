import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Profile } from '../../web/server/personal/storage.mjs';
import { Runtime } from '../../web/server/personal/runtime.mjs';
import { createOAuthProvider } from '../../web/server/personal/bridge.mjs';

const reader = { name:'projectInfo', annotations:{ readOnlyHint:true }, inputSchema:{ type:'object' } };

test('HTTP MCP OAuth credentials stay scoped to their authorization server and browser failures clear the callback timer', async () => {
  const firstIssuer = 'https://auth-a.example';
  const provider = createOAuthProvider({ url:'https://mcp.example/mcp' }, JSON.stringify({
    version:1, currentIssuer:firstIssuer,
    clients:{ [firstIssuer]:{ client_id:'client-a' } },
    tokens:{ [firstIssuer]:{ access_token:'token-a' } },
  }), async () => { throw new Error('browser unavailable'); }, async () => {});

  assert.equal(provider.provider.clientInformation({ issuer:firstIssuer }).client_id,'client-a');
  assert.equal(provider.provider.clientInformation({ issuer:'https://auth-b.example' }),undefined);
  assert.equal(provider.provider.tokens({ issuer:firstIssuer }).access_token,'token-a');
  assert.equal(provider.provider.tokens({ issuer:'https://auth-b.example' }),undefined);

  await provider.prepare();
  const state = provider.provider.state();
  const authorization = new URL('https://auth-a.example/authorize');
  authorization.searchParams.set('redirect_uri',provider.provider.redirectUrl);
  authorization.searchParams.set('state',state);

  const savedSetTimeout = globalThis.setTimeout;
  const savedClearTimeout = globalThis.clearTimeout;
  const timers = [];
  globalThis.setTimeout = (callback, delay) => {
    const timer = { callback, delay, cleared:false, unref() {} };
    timers.push(timer);
    return timer;
  };
  globalThis.clearTimeout = timer => { if (timer) timer.cleared = true; };
  try {
    await assert.rejects(provider.provider.redirectToAuthorization(authorization.href), /browser unavailable/);
    assert.equal(timers.length,1);
    assert.equal(timers[0].delay,5 * 60 * 1000);
    assert.equal(timers[0].cleared,true);
  } finally {
    globalThis.setTimeout = savedSetTimeout;
    globalThis.clearTimeout = savedClearTimeout;
    await provider.close();
  }
});

test('closing an HTTP MCP OAuth provider cancels its pending browser callback', async () => {
  let browserStarted;
  const started = new Promise(resolve => { browserStarted = resolve; });
  const provider = createOAuthProvider({ url:'https://mcp.example/mcp' }, undefined,
    async () => { browserStarted(); }, async () => {});
  await provider.prepare();
  const state = provider.provider.state();
  const authorization = new URL('https://auth.example/authorize');
  authorization.searchParams.set('redirect_uri',provider.provider.redirectUrl);
  authorization.searchParams.set('state',state);

  const savedSetTimeout = globalThis.setTimeout;
  const savedClearTimeout = globalThis.clearTimeout;
  const timers = [];
  globalThis.setTimeout = (callback, delay) => {
    const timer = { callback, delay, cleared:false, unref() {} };
    timers.push(timer);
    return timer;
  };
  globalThis.clearTimeout = timer => { if (timer) timer.cleared = true; };
  try {
    const flow = provider.provider.redirectToAuthorization(authorization.href);
    await started;
    await provider.close();
    await assert.rejects(flow, error => error.personalCode === 'denied');
    assert.equal(timers.length,1);
    assert.equal(timers[0].cleared,true);
  } finally {
    globalThis.setTimeout = savedSetTimeout;
    globalThis.clearTimeout = savedClearTimeout;
    await provider.close();
  }
});

test('HTTP MCP OAuth registers a public client, completes PKCE in the browser, and keeps tokens private', { timeout:15000 }, async t => {
  const calls = { registration:[], tokens:[], tools:[], opens:[], requests:[] };
  let base, challenge;
  let cancelNext = false;
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, base);
    calls.requests.push({ method:request.method, path:url.pathname, type:request.headers['content-type'] ?? '' });
    const json = (status, value) => response.writeHead(status, { 'content-type':'application/json' }).end(JSON.stringify(value));
    let body = '';
    for await (const chunk of request) body += chunk;
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp') {
      json(200, { resource:base + '/mcp', authorization_servers:[base], scopes_supported:['mcp:read'] });
      return;
    }
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      json(200, { issuer:base, authorization_endpoint:base + '/authorize', token_endpoint:base + '/token',
        registration_endpoint:base + '/register', response_types_supported:['code'], grant_types_supported:['authorization_code','refresh_token'],
        code_challenge_methods_supported:['S256'], token_endpoint_auth_methods_supported:['none'] });
      return;
    }
    if (url.pathname === '/register') {
      assert.ok(body, 'OAuth registration body missing: ' + JSON.stringify(calls.requests));
      const registration = JSON.parse(body);
      calls.registration.push(registration);
      json(201, { client_id:'public-fixture-client', redirect_uris:registration.redirect_uris,
        token_endpoint_auth_method:'none', grant_types:registration.grant_types, response_types:registration.response_types });
      return;
    }
    if (url.pathname === '/token') {
      const form = new URLSearchParams(body);
      const grantType = form.get('grant_type');
      calls.tokens.push(grantType);
      assert.equal(form.get('client_secret'),null);
      if (grantType === 'authorization_code') {
        assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'),challenge);
      } else {
        assert.equal(grantType,'refresh_token');
        assert.equal(form.get('refresh_token'),'oauth-refresh-fixture');
      }
      json(200, { access_token:'oauth-access-fixture', refresh_token:'oauth-refresh-fixture', token_type:'Bearer', expires_in:3600, scope:'mcp:read' });
      return;
    }
    if (url.pathname === '/mcp') {
      if (request.method !== 'POST') { response.writeHead(405, { allow:'POST' }).end(); return; }
      if (request.headers.authorization !== 'Bearer oauth-access-fixture') {
        response.writeHead(401, { 'www-authenticate':`Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` }).end();
        return;
      }
      const message = JSON.parse(body);
      if (message.id === undefined) { response.writeHead(202).end(); return; }
      if (message.method === 'initialize') {
        json(200, { jsonrpc:'2.0', id:message.id, result:{ protocolVersion:message.params.protocolVersion,
          capabilities:{ tools:{} }, serverInfo:{ name:'oauth-fixture', version:'1' } } });
      } else if (message.method === 'tools/list') {
        calls.tools.push(request.headers.authorization);
        json(200, { jsonrpc:'2.0', id:message.id, result:{ tools:[reader] } });
      } else json(400, { jsonrpc:'2.0', id:message.id, error:{ code:-32601, message:'Unsupported' } });
      return;
    }
    response.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const address = server.address();
  base = `http://127.0.0.1:${address.port}`;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeIdleConnections?.(); }));

  const path = join(mkdtempSync(join(tmpdir(),'oauth-')), 'profile.sqlite');
  const vault = {
    encryptString(value) { return Buffer.from(value).map(byte => byte ^ 0x5a); },
    decryptString(value) { return Buffer.from(value).map(byte => byte ^ 0x5a).toString(); },
  };
  const open = async value => {
    const authorization = new URL(value);
    calls.opens.push(authorization.origin);
    assert.equal(authorization.pathname,'/authorize');
    assert.equal(authorization.searchParams.get('client_id'),'public-fixture-client');
    assert.equal(authorization.searchParams.get('code_challenge_method'),'S256');
    challenge = authorization.searchParams.get('code_challenge');
    const callback = new URL(authorization.searchParams.get('redirect_uri'));
    callback.searchParams.set('state',authorization.searchParams.get('state'));
    if (cancelNext) callback.searchParams.set('error','access_denied');
    else callback.searchParams.set('code','fixture-code');
    const returned = await fetch(callback);
    assert.equal(returned.status,cancelNext ? 400 : 200);
    cancelNext = false;
  };
  let store = new Profile(path,vault);
  let runtime = new Runtime(store,() => {}, open);
  const stores = [store], runtimes = [runtime];
  t.after(async () => {
    await Promise.all(runtimes.flatMap(instance => [...instance.bridges.values()].map(bridge => bridge.close())));
    for (const profile of stores) { try { profile.db.close(); } catch {} }
  });
  const id = await runtime.profile({ name:'Roblox MCP', url:base + '/mcp', sse:false, auth:'oauth' });
  assert.equal(calls.registration.length,1);
  assert.equal(calls.registration[0].token_endpoint_auth_method,'none');
  assert.equal(calls.registration[0].client_secret,undefined);
  assert.deepEqual(calls.opens,[base]);
  assert.equal(calls.tokens.length,1);
  assert.equal(calls.tools.length,1);
  assert.equal(runtime.state().profiles[0].auth,'oauth');
  assert.doesNotMatch(JSON.stringify(runtime.state()),/oauth-access-fixture|oauth-refresh-fixture|public-fixture-client/);
  assert.doesNotMatch(JSON.stringify(store.clean({ text:'oauth-access-fixture oauth-refresh-fixture' })),/oauth-access-fixture|oauth-refresh-fixture/);
  assert.match(JSON.stringify(runtime.state().profiles[0].catalog),/projectInfo/);
  const credentialsBeforeCancel = store.secrets.size;
  const tokenTypesBeforeCancel = [...calls.tokens];
  cancelNext = true;
  await assert.rejects(runtime.profile({ name:'Cancelled MCP', url:base + '/mcp', sse:false, auth:'oauth' }), error => error.personalCode === 'denied');
  assert.equal(runtime.state().profiles.length,1);
  assert.equal(store.secrets.size,credentialsBeforeCancel);
  assert.deepEqual(calls.tokens,tokenTypesBeforeCancel);
  await runtime.bridges.get(id)?.close();
  runtime.bridges.clear();
  const encrypted = store.db.prepare('SELECT encrypted FROM vault WHERE name=?').get(id)?.encrypted;
  assert.ok(encrypted);
  assert.doesNotMatch(Buffer.from(encrypted).toString(),/oauth-access-fixture|oauth-refresh-fixture|public-fixture-client/);
  store.db.close();

  store = new Profile(path,vault);
  stores.push(store);
  let openedAfterRestart = false;
  runtime = new Runtime(store,() => {}, async () => { openedAfterRestart = true; });
  runtimes.push(runtime);
  const registrationsBeforeRestart = calls.registration.length;
  await runtime.profile({ id, name:'Roblox MCP', url:base + '/mcp', sse:false, auth:'oauth' });
  assert.equal(openedAfterRestart,false);
  assert.equal(calls.registration.length,registrationsBeforeRestart);
  assert.deepEqual(calls.tokens, [...tokenTypesBeforeCancel,'refresh_token']);
  assert.equal(calls.tools.length,2);
  assert.doesNotMatch(JSON.stringify(runtime.state()),/oauth-access-fixture|oauth-refresh-fixture|public-fixture-client/);
  await runtime.configure({ profile:id });
});
