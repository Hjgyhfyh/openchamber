import { z } from 'zod';
import { digest, fail } from './boundary.mjs';

const key = z.string().trim().min(1).max(256);
const name = z.union([key,z.number().int().nonnegative().safe().transform(String)]);
const object = z.object({ id:name, parentId:name.nullish(), name:key });
const observation = z.object({
  projectId:name, projectVersion:name.optional(), clientId:name.optional(),
  tree:z.object({ nodes:z.array(object).max(50000), complete:z.boolean().default(false) }).optional(),
  telemetry:z.object({accessedObjectIds:z.array(name).max(50000),executed:z.literal(true),actor:z.literal('executor')}).optional(),
  verification:z.object({passed:z.literal(true),id:name}).optional(),
});
const scope = z.object({session:z.uuid(),profile:z.uuid(),target:key});
const record = z.object({
  id:z.uuid().optional(), kind:z.enum(['preference','fact','decision','failedAttempt','ideaNote']),
  topic:key, text:z.string().trim().min(1).max(6000), source:key,
  confirmed:z.boolean(), pinned:z.boolean(), version:z.string().max(256).optional(),
});
const safe = (store,item) => {
  const serialized = JSON.stringify(item);
  if (digest(store.clean(item)) !== digest(item) ||
    /\[•••\]|-----BEGIN |(?:sk-|github_pat_|ghp_|AKIA)[a-zA-Z0-9_-]{10,}|(?:пароль|токен|секрет|password|token|key)\s*[=:]|file:\/\/|(?:[A-Za-z]:\\\\|\/(?:home|Users)\/)/i.test(serialized)) fail('secret');
};

export function coverage(snapshot) {
  const nodes = snapshot?.tree?.nodes ?? [];
  const accessed = new Set(snapshot?.accessed);
  return {nodes,complete:snapshot?.tree?.complete ?? false, known:snapshot?.accessed != null,
    ids:nodes.filter(node => accessed.has(node.id)).map(node => node.id)};
}

export class Projects {
  verified = new Map();
  constructor(store) { this.store = store; }
  disconnected(profile) {
    for (const [session,route] of this.verified) if (route.profile===profile) this.verified.delete(session);
  }
  bind(input) {
    const route = scope.parse(input);
    const binding = this.store.get('binding:'+route.session);
    if (binding && (binding.profile!==route.profile || binding.target!==route.target)) fail('lost');
    return route;
  }
  observe(plan, structured) {
    const result = observation.safeParse(structured);
    if (!result.success) return;
    const {projectId,projectVersion,tree,telemetry,verification} = result.data;
    const {session,profile,target,run} = plan;
    const clientId=result.data.clientId ?? (target==='@dedicated'?undefined:target);
    if (clientId && target!=='@dedicated' && clientId!==target) return;
    if (tree && new Set(tree.nodes.map(row => row.id)).size!==tree.nodes.length) return;
    if (digest(this.store.clean(result.data))!==digest(result.data)) return;
    const sensitive=this.store.get('sensitive:'+session,false);
    const previous=sensitive ? this.verified.get(session) : this.store.get('observed:'+session);
    const same = previous?.projectId===projectId && previous.profile===profile && previous.target===target &&
      previous.clientId===clientId;
    const prior = same && previous.run===run ? previous : undefined;
    const current = {projectId,profile,target,clientId,run,version:projectVersion ?? (same ? previous.version : '')};
    this.verified.set(session,current);
    const accessed = telemetry ? [...new Set([...(prior?.accessed ?? []),...telemetry.accessedObjectIds])] : prior?.accessed;
    const snapshot = { ...current,tree:tree ?? prior?.tree,accessed };
    if (!sensitive) this.store.set('observed:'+session,snapshot);
    else this.verified.set(session,snapshot);
    return {verified:Boolean(verification), revision:digest([projectId,current.version,clientId]), verification:verification?.id};
  }
  map(session) {
    const saved = this.store.get('observed:'+session);
    const current = this.verified.get(session);
    const snapshot = this.store.get('sensitive:'+session,false) ? current : saved;
    const last = this.store.db.prepare("SELECT data FROM events WHERE session=? AND json_extract(data,'$.mode')='work' ORDER BY seq DESC LIMIT 1").get(session);
    if (!snapshot || last && JSON.parse(last.data).run!==snapshot.run) return coverage();
    return coverage(snapshot);
  }
  configure(input) {
    const route = this.bind(input);
    const {project,version,sensitive} = z.object({project:z.string().trim().max(256),version:z.string().trim().max(256),sensitive:z.boolean()}).parse(input);
    safe(this.store,{project,version});
    this.store.set('sensitive:'+route.session,sensitive);
    this.store.set('scope:'+route.session,{...route,project,version});
    const previous=this.verified.get(route.session) ?? this.store.get('observed:'+route.session);
    const same=previous?.profile===route.profile && previous?.target===route.target && previous?.projectId===project;
    const clientId=route.target==='@dedicated' ? same ? previous.clientId : undefined : route.target;
    if (project) this.verified.set(route.session,{...route,projectId:project,version,clientId,manual:true});
    else if (this.verified.get(route.session)?.manual) this.verified.delete(route.session);
    return this.view(route);
  }
  view(input) {
    const {session,profile,target} = this.bind(input);
    const sensitive = this.store.get('sensitive:'+session,false);
    const identity = this.verified.get(session) ?? this.store.get('observed:'+session);
    const saved = this.store.get('scope:'+session);
    const same = item => item && item.target===target && item.profile===profile;
    const project = same(identity) ? identity.projectId : same(saved) ? saved.project : '';
    const version = same(identity) ? identity.version : same(saved) ? saved.version : '';
    const scopeId = project ? digest([profile,target,project,identity?.clientId ?? '']) : null;
    const verified = same(this.verified.get(session)) && !sensitive;
    const rows = sensitive ? [] : this.store.get('records',[]).filter(row => row.scope===scopeId || row.scope==='global');
    return {project,version,cardRevision:digest([scopeId,version,rows]),verified:Boolean(verified),scopeId,sensitive,records:rows.map(row => ({
      ...row, stale:row.scope!=='global' && row.version!==version,
      conflict:rows.some(other => other.scope===row.scope && other.topic===row.topic && other.text!==row.text),
    }))};
  }
  save(input) {
    const data = this.view(input);
    if (data.sensitive || !data.verified) fail('lost');
    const {session} = input;
    const rows = this.store.get('records',[]);
    const batch = z.array(record).max(1000).parse(input.records);
    const ids = data.records.map(row => row.id);
    for (const item of batch) {
      safe(this.store,item);
      if (item.kind==='decision' && !item.confirmed) fail('confirmation');
      const index = item.id ? rows.findIndex(row => row.id===item.id) : -1;
      if (item.id && (index<0 || !ids.includes(item.id))) fail('lost');
      const next = {...item, id:item.id ?? crypto.randomUUID(), time:Date.now(),session,
        run:this.verified.get(session)?.run,scope:item.kind==='preference'?'global':data.scopeId,version:item.version ?? data.version};
      if (!next.scope) fail('lost');
      if (index<0) rows.push(next); else rows[index]=next;
    }
    this.store.set('records',rows);
    return this.view(input);
  }
  remove(input) {
    const data = this.view(input);
    if (!data.records.some(row => row.id===input.id)) fail('lost');
    this.store.set('records',this.store.get('records',[]).filter(row => row.id!==input.id));
    return this.view(input);
  }
  context(route,ids) {
    const view = this.view(route);
    if (!view.verified) fail('lost');
    return ids.map(id => {
      const row = view.records.find(record => record.id===id);
      if (!row || row.stale) fail('stale');
      const status = row.confirmed ? 'confirmed' : 'hypothesis';
      return { role:'user', source:'memory · '+row.id, memory:id, text:
        '[memory · historical · '+row.kind+' · '+status+(row.conflict?' · conflict':'')+' · '+row.source+' · '+new Date(row.time).toISOString()+']\n'+
        row.topic+'\n'+row.text+'\n[/memory]' };
    });
  }
}
