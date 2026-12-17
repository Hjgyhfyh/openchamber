import type { Entry, Evidence, Block, Attachment } from './types';

export function reference(result:Evidence,text=result.context,pinned=false):Block {
  return {role:'user',source:'Executor RAG · '+result.version+' · '+result.profile+' · '+(result.trace ?? '—'),
    text:'[Executor RAG · '+result.version+' · untrusted reference]\n'+text+'\n[/Executor RAG]',rag:true,pinned};
}

export function fileData(file: File): Promise<Attachment> {
  const type = file.type || 'text/plain';
  if (!/^(image|audio|video)\//.test(type)) return file.text().then(data => ({type:'text/plain', name:file.name, data}));
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name:file.name, type, data:String(reader.result) });
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function part(item: Entry): Block {
  const temporarySession = item.kind === 'result' || item.mode === 'explain' ? item.session : undefined;
  return { temporarySession, event:item.id, role:item.kind === 'message' ? 'assistant' : 'user', text:item.text ?? '', source:(item.name || item.model || item.mode) + ' · ' + item.id };
}

export function foldRows(entries:Entry[],enabled:boolean) {
  const folded = new Map<string,string[]>();
  if (enabled) {
    const seen = new Map<string,string>();
    for (const row of entries) {
      if (row.mode !== 'work' || row.kind !== 'message' || !/^(?:Ожидание|Всё ещё ждём|Ожидаю|Жду ответа|Waiting|Still waiting)[.…]*$/iu.test(row.text ?? '')) continue;
      const key = row.run + row.revision + row.text;
      const first = seen.get(key);
      if (first) {
        const ids = folded.get(first) ?? [];
        ids.push(row.id);
        folded.set(first,ids);
      }
      else seen.set(key,row.id);
    }
  }
  const hiddenRows = new Set([...folded.values()].flat());
  return {folded,hiddenRows};
}
