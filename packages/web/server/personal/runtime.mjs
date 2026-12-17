import { Projects } from './project.mjs';
import { ContextFilter, sorting } from './filter.mjs';
import { Explanations, guide, mergeGuide } from './explanation.mjs';
import { z } from 'zod';
import { bindTools, connect, createOAuthProvider } from './bridge.mjs';
import { checkPolicy, digest, endpoint, errorCode, fail, redact } from './boundary.mjs';
import { generate, assemble, models, routes, Runs } from './engine.mjs';
import { classify, classifyText, estimateCost, Quota } from './meter.mjs';

const id = z.uuid();
const short = z.string().max(512);
const providerName = z.enum(['go','openai','openrouter','zen','jev']);
const credentials = z.object({ provider: providerName, key: z.string().max(8192).optional() });
const profileForm = z.object({
  name: short.min(1), url: short, id: id.optional(), sse: z.boolean(), token: z.string().max(8192).optional(),
  auth: z.enum(['anonymous','bearer','oauth']).optional(),
});
const block = z.object({ cardRevision:short.optional(), memory:id.optional(), memoryRoute:z.object({session:id,profile:id,target:short}).optional(), event:id.optional(), role: z.enum(['user','assistant']), text: z.string(), source: short });
const packet = z.object({
  session: id, kind: z.enum(['work','chat','explain','jev']), profile: id.optional(), target: short,
  provider: providerName, model: short, input: z.string().min(1).max(500000),
  blocks: z.array(block), attachments: z.array(z.object({ type: short, name: short, data: z.string() })),
  confirm: short.optional(), conversationPrompt: z.boolean().optional(),
});
const prompts = z.object({
  main: z.string(), enabled: z.boolean(), commentary: z.string(), comment: z.boolean(),
  chat: z.string(), tone: z.string(), humor: z.string(), explain: z.string(), review: z.boolean(), analysisEnabled:z.boolean().default(true), jevEnabled:z.boolean().default(true),
});
const defaults = { analysisEnabled:true, jevEnabled:true, enabled: true, main: '', comment: false, commentary: 'Кратко сообщай о начале долгой задачи, существенных результатах, затруднениях и следующем шаге.',
  chat: '', tone: '', humor: '', explain: 'Объясни только выделенный фрагмент на русском языке.', review: false };
const cleanSession = (session, kind, profile, target) => ({ session, kind, profile, target });

export class Runtime {
  runs = new Runs();
  filter = new ContextFilter(this);
  explanations = new Explanations(this);
  settings() { return { ...defaults, ...this.store.get('prompts',{}) }; }
  bridges = new Map();
  checking = new Set();
  classifications = new Map();
  constructor(profile, emit, openExternal) {
    this.store = profile;
    this.projects = new Projects(profile);
    this.emit = emit;
    this.openExternal = openExternal;
    this.quota = new Quota(profile);
  }
  get busy() { return this.filter.controllers.size > 0 || this.explanations.active.size > 0 || this.runs.active.size > 0 || this.classifications.size > 0; }

  state() {
    const store = this.store;
    const profiles = store.get('profiles', []).map(p => ({
      ...p, catalog: this.bridges.get(p.id)?.catalog, token: store.secrets.has(p.id),
    }));
    const providers = [...Object.keys(routes),'jev'].map(name => ({
      name, connected: store.secrets.has(name), account: store.account(name),
      catalog: store.get('models:' + store.account(name), []), status: store.get('status:' + name, ''),
    }));
    return {
      profiles, providers, sorting, reviews:[...this.filter.pending.values()].map(item => item.packet), prompts:this.settings(), classifyText, guide, mergeGuide, explaining:[...this.explanations.active.keys()],
      secure: Boolean(store.vault), vaultError: Boolean(store.vaultError), quota: this.quota.state(), costs: store.costs(),
      active: [...this.runs.active.values()].map(item => item.session).concat([...this.classifications.keys()]),
      worker: this.runs.active.get('work')?.session, sessions: store.get('sessions', []),
    };
  }

  async provider(data) {
    checkPolicy();
    const { provider, key } = credentials.parse(data);
    if (this.busy || this.checking.has(provider)) fail('busy');
    this.checking.add(provider);
    try {
      const secret = key?.trim() ?? this.store.secrets.get(provider);
      if (!secret || provider === 'jev') {
        this.store.secret(provider, key?.trim());
        return this.store.set('status:' + provider, secret ? 'unverified' : '');
      }
      const catalog = await models(provider, secret);
      if (digest(redact(catalog, [secret])) !== digest(catalog)) fail('secret');
      this.store.secret(provider, secret);
      this.store.set('models:' + this.store.account(provider), catalog);
      this.store.set('status:' + provider, 'listed');
      if (provider === 'go') await this.quota.refresh();
    } catch (error) {
      this.store.set('status:' + provider, errorCode(error));
      throw error;
    } finally { this.checking.delete(provider); }
  }

  async profile(data) {
    checkPolicy();
    const { id: existing, url, name, sse, token, auth } = profileForm.parse(data);
    const profileId = existing || crypto.randomUUID();
    if (this.runs.active.has('work') || this.checking.has(profileId)) fail('busy');
    const profiles = this.store.get('profiles', []);
    const old = profiles.find(row => row.id === profileId);
    if (existing && !old) fail('lost');
    const address = endpoint(url).href;
    if (old && (old.url !== address || old.sse !== sse)) fail('newProfile');
    const previous = this.store.secrets.get(profileId);
    const oldAuth = old?.auth ?? (old?.authenticated ? 'bearer' : 'anonymous');
    const mode = auth ?? (token?.trim() ? 'bearer' : oldAuth);
    const secret = mode === 'bearer' ? token?.trim() ?? (oldAuth === 'bearer' ? previous : undefined) : undefined;
    if (mode === 'bearer' && !secret) fail('denied');
    if (mode === 'oauth' && sse) fail('oauthHttp');
    const changed = Boolean(old && (mode !== oldAuth || mode === 'bearer' && secret !== previous));
    const next = { id: changed ? crypto.randomUUID() : profileId, name, url: address, sse, auth:mode,
      authenticated: mode === 'oauth' || Boolean(secret),
      approved: changed ? [] : old?.approved ?? [] };

    this.checking.add(profileId);
    try {
      const current = this.bridges.get(profileId);
      let oauth;
      if (mode === 'oauth') {
        oauth = createOAuthProvider(next, oldAuth === 'oauth' ? previous : undefined, this.openExternal,
          value => this.store.secret(next.id, value));
        try { await oauth.authorize(); }
        catch (error) {
          if (!old || changed) this.store.secret(next.id, '');
          else if (oldAuth === 'oauth') this.store.secret(profileId, previous ?? '');
          throw error;
        }
      }
      const bridge = await connect(next, secret, () => {
        if (this.bridges.get(next.id) !== bridge) return;
        this.projects.disconnected(next.id);
        this.bridges.delete(next.id);
        void bridge.close().catch(() => {});
        this.emit({ kind: 'refresh' });
      }, oauth?.provider);
      const profileData = [next,bridge.catalog];
      if (digest(this.store.clean(profileData)) !== digest(profileData)) {
        await bridge.close().catch(() => {});
        fail('secret');
      }
      this.store.secret(next.id, mode === 'oauth' ? oauth.saved() : secret);
      this.store.set('profiles', [...this.store.get('profiles', []).filter(row => row.id !== profileId), next]);
      if (changed) {
        this.bridges.delete(profileId);
        this.store.secret(profileId, '');
      }
      this.projects.disconnected(profileId);
      this.bridges.set(next.id, bridge);
      await current?.close().catch(() => {});
      return next.id;
    } catch (error) {
      if (!old || changed) this.store.secret(next.id, '');
      throw error;
    } finally { this.checking.delete(profileId); }
  }

  async configure(data) {
    const { profile, approved } = z.object({ profile: id, approved: z.array(short).optional() }).parse(data);
    if (this.runs.active.has('work') || this.checking.has(profile)) fail('busy');
    const profiles = this.store.get('profiles', []);
    if (!approved) {
      await this.bridges.get(profile)?.close();
      this.projects.disconnected(profile);
      this.bridges.delete(profile);
      this.store.secret(profile, '');
      this.store.set('profiles', profiles.filter(p => p.id !== profile));
    } else {
      this.store.set('profiles', profiles.map(p => p.id === profile ? { ...p, approved } : p));
    }
  }

  plan(input, preview) {
    const data = packet.parse(input);
    const { session, kind, profile, target, attachments, model, provider } = data;
    const work = kind === 'work';
    const settings = this.settings();
    if (kind === 'explain' && !settings.analysisEnabled) fail('featureOff');
    const binding = this.store.get('binding:' + session);
    const chosen = cleanSession(session, kind, work ? profile : undefined, work ? target : '');
    if (kind === 'jev' || provider === 'jev') fail('denied');
    if (kind !== 'explain' && binding && digest(binding) !== digest(chosen)) fail('lost');
    if (!preview && kind !== 'chat' && (provider !== 'go' || !/deepseek/i.test(model))) fail('model');
    const account = this.store.account(provider);
    const found = this.store.get('models:' + account, []).find(row => row.id === model);
    if (!preview && (!found || !account)) fail('model');
    if (attachments.some(a => !a.type.startsWith('text/') && !found?.formats.includes('image'))) fail('format');
    if (attachments.reduce((n, file) => n + file.data.length, 0) > 40 * 1024 * 1024) fail('format');
    const bridge = work && this.bridges.get(profile);
    const approved = this.store.get('profiles', []).find(p => p.id === profile)?.approved ?? [];
    const tools = bridge ? bindTools(bridge.catalog, target, approved) : [];
    if (!preview && work && (!bridge || !tools.length)) fail('target');
    if (kind === 'explain' && (data.blocks.length || attachments.length)) fail('denied');
    const system = (work ? [settings.enabled && settings.main, settings.comment && settings.commentary]
      : kind === 'explain' ? [settings.explain] : data.conversationPrompt ? [settings.chat, settings.tone, settings.humor] : [])
      .filter(Boolean).join('\n\n');
    const validate = () => {
      for (const item of data.blocks) if (item.memory || item.cardRevision) {
        const route = work ? {session,profile,target} : item.memoryRoute;
        if (item.cardRevision) {
          const view = this.projects.view(route);
          if (!view.verified || view.cardRevision!==item.cardRevision || item.role!=='user') fail('stale');
          continue;
        }
        const [expected] = this.projects.context(route,[item.memory]);
        if (item.text!==expected.text || item.role!=='user') fail('stale');
      }
    };
    validate();
    const request = assemble({ ...data, system });
    if (JSON.stringify(this.store.clean(request)) !== JSON.stringify(request)) fail('secret');
    const fingerprint = { chosen, provider, model, account, approved, revision: settings, inputs: data.blocks, tools };
    return { ...data, validate, tools, request, fingerprint, chosen, bridge, pricing: found?.pricing, key: this.store.secrets.get(provider), account };
  }

  async preview(data) {
    const plan = this.plan(data, true);
    const controller = new AbortController();
    return generate(plan, { preview: true, clean: value => this.store.clean(value), signal: controller.signal });
  }

  start(input) {
    checkPolicy();
    const data = packet.parse(input);
    const { kind, session } = data;
    const store = this.store;
    const jev = kind === 'jev';
    const plan = jev ? { ...data, provider: 'jev', model: 'jev-latest', account: store.account('jev') } : this.plan(data, false);
    if (jev && !this.settings().jevEnabled) fail('featureOff');
    if (jev && !plan.account) fail('denied');
    if (this.checking.has(plan.profile) || this.checking.has(plan.provider) || this.classifications.has(session) ||
        this.runs.active.has(kind === 'work' ? 'work' : session) ||
        [...this.runs.active.values()].some(active => active.session === session && kind !== 'explain')) fail('busy');
    const sessions = store.get('sessions', []);
    if (sessions.some(row => row.session === session && row.archive)) fail('denied');
    const first = !sessions.some(row => row.session === session);
    if (first && !['work','chat'].includes(kind)) fail('lost');
    if (first && store.get('prompts', defaults).review && !data.confirm) fail('review');
    const run = crypto.randomUUID();
    if (kind === 'work') {
      plan.run = run;
      plan.observe = structured => {
        const observation = this.projects.observe(plan,structured);
        if (observation) plan.revision = observation.revision;
        return observation;
      };
      plan.filter = (body,origins,signal) => this.filter.prepare(plan,body,origins,signal);
    }
    const meta = { run, session, account: plan.account, provider: plan.provider, model: plan.model, mode: kind };
    const persist = item => this.emit(store.append({ ...meta, ...item }));
    let buffer = '', attempt, started = false;
    const event = item => {
      if (item.kind === 'delta') {
        buffer += item.text;
        this.emit({ ...meta, kind: 'delta', text: store.clean(buffer), attempt });
        return;
      }
      if (item.kind === 'request') {
        attempt = item.attempt;
        store.charge({ ...meta, kind, attempt });
        if (first) {
          store.set('binding:' + session, plan.chosen);
          const all = store.get('sessions', []);
          if (!all.some(s => s.session === session)) store.set('sessions', [...all, { ...plan.chosen, title: store.clean(data.input).slice(0, 64) }]);
        }
        if (!started) {
          started = true;
          persist({ kind: 'input', text: store.clean(data.input) });
        }
      }
      if (item.kind === 'step') {
        const { usage, ms, firstToken, actual } = item;
        if (buffer) {
          persist({ kind: 'message', attempt, revision:plan.revision, status: item.status, text: store.clean(buffer) });
          buffer = '';
        }
        const estimate = !plan.attachments.length ? estimateCost(plan.provider, plan.pricing, usage) : undefined;
        store.charge({ ...meta, kind, account: plan.account, attempt, usage, ms, firstToken, actual, estimate });
        delete item.usage;
      }
      persist(item);
    };
    store.begin(run, session);
    const controller = new AbortController();
    if (jev) this.classifications.set(session, controller);
    const task = jev ? classify(store.clean(data.input), store.secrets.get('jev'), controller.signal, event)
      : this.runs.start(plan, { event, clean: value => store.clean(value) });
    void task.then(() => 'ok', error => errorCode(error)).then(status => {
      if (jev) this.classifications.delete(session);
      if (buffer) persist({ kind: 'message', attempt, status: 'interrupted', text: store.clean(buffer) });
      store.db.exec('BEGIN IMMEDIATE');
      const final = store.append({ ...meta, kind:'end', status });
      store.done(run);
      store.db.exec('COMMIT');
      this.emit(final);
      if (plan.provider === 'go') void this.quota.refresh()?.then(() => this.emit({ kind: 'refresh' }));
    });
    return run;
  }

  async action(name, data) {
    switch (name) {
      case 'state': return this.state();
      case 'profile': return this.profile(data);
      case 'provider': return this.provider(data);
      case 'configure': return this.configure(data);
      case 'memoryView': return this.projects.view(data);
      case 'memoryScope': return this.projects.configure(data);
      case 'memorySave': return this.projects.save(data);
      case 'memoryRemove': this.filter.cache.clear(); return this.projects.remove(data);
      case 'memoryContext': return this.projects.context(data,z.array(id).parse(data.ids));
      case 'map': return this.projects.map(id.parse(data));
      case 'assess': return this.filter.assess(data);
      case 'filterPrefs': return this.filter.prefs(id.parse(data));
      case 'filterSave': return this.filter.configure(data);
      case 'reviewDecision': return this.filter.decide(data);
      case 'keepNext': {
        const { session,ids } = z.object({session:id,ids:z.array(id)}).parse(data);
        return this.filter.pin(session,ids);
      }
      case 'explainPreview': return this.explanations.prepare(data);
      case 'explainSend': return this.explanations.send(data);
      case 'explainStop': this.explanations.active.get(id.parse(data))?.abort(); return;
      case 'preview': return this.preview(data);
      case 'start': return this.start(data);
      case 'stop': this.runs.stop(id.parse(data)); this.classifications.get(data)?.abort(); return;
      case 'safeText': {
        const value = z.string().parse(data);
        return this.store.clean(value) === value;
      }
      case 'history': return this.store.list(id.parse(data));
      case 'forget':
        if (this.explanations.active.has(data) || this.runs.active.get('work')?.session === data) fail('busy');
        this.filter.reset(id.parse(data));
        return this.store.forget(data);
      case 'prompts': {
        const value = prompts.parse(data);
        if (digest(this.store.clean(value)) !== digest(value)) fail('secret');
        this.store.set('prompts',value);
        this.filter.reset();
        if (!value.jevEnabled) for (const task of this.classifications.values()) task.abort();
        return;
      }
      case 'quota': return this.quota.refresh();
      default: fail('denied');
    }
  }
}
