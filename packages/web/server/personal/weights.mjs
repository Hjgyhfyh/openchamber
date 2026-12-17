import { isString } from '../lib/shared/object-guards.ts';
import { spawn } from 'node:child_process';
import { basename, join } from 'node:path';
import { open, rename, stat, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { checkPolicy, fail } from './boundary.mjs';
import { loopback, probe, readConfig } from './indexDetails.mjs';

export class Weights {
  children = new Map();
  constructor(knowledge) { this.knowledge=knowledge; }
  async spec(role) {
    checkPolicy();
    if (!['embedding','reranker'].includes(role)) fail('denied');
    const data=this.knowledge.connection?.data;
    if (!data) fail('database');
    const spec=(await readConfig(data,'executor-rag'))[role];
    if (!spec || !loopback(spec.base_url) || !new URL(spec.base_url).port) fail('url');
    return spec;
  }
  async describe(role,repo) {
    const spec=await this.spec(role);
    if (!/^[\w-]+\/[\w.-]+$/.test(repo)) fail('url');
    const file=basename(spec.model_path);
    if (!/^[\w.-]+\.gguf$/i.test(file)) fail('format');
    const response=await fetch('https://huggingface.co/api/models/'+repo+'?blobs=true',{
      redirect:'error',signal:AbortSignal.timeout(15000),
    });
    if (!response.ok) fail('offline');
    const meta=await response.json();
    const item=meta.siblings?.find(row => row.rfilename===file);
    const license=meta.cardData?.license;
    if (!Number.isSafeInteger(item?.size) || item.size<1 || item.size>8000000000 ||
      !/^[a-f0-9]{64}$/.test(item.lfs?.sha256) || !isString(license) || !/^[a-f0-9]{40}$/.test(meta.sha)) fail('format');
    return {file,license,size:item.size,hash:item.lfs.sha256,url:'https://huggingface.co/'+repo+'/resolve/'+meta.sha+'/'+file};
  }
  async download(role,repo,approve) {
    const info=await this.describe(role,repo);
    const data=this.knowledge.connection?.data;
    if (!data || !await approve(info)) fail('cancel');
    const target=join(data,info.file);
    if (await stat(target).catch(()=>null)) fail('duplicate');
    const signal=this.knowledge.operation.signal;
    let url=new URL(info.url),res;
    for (let i=0;i<5;i++) {
      if (url.protocol!=='https:' || !/(^|\.)(huggingface\.co|hf\.co)$/.test(url.hostname)) fail('url');
      res=await fetch(url,{redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(900000)])});
      if (res.ok) break;
      if (![301,302,303,307,308].includes(res.status)) fail('offline');
      url=new URL(res.headers.get('location'),url);
    }
    if (!res?.ok || !res.body) fail('offline');
    const path=target+'.part';
    const out=await open(path,'wx',0o600);
    const hash=createHash('sha256');
    let bytes=0;
    try {
      for await (const chunk of res.body) {
        bytes+=chunk.length;
        if (bytes>info.size) fail('format');
        hash.update(chunk);
        await out.writeFile(chunk);
      }
      if (bytes!==info.size || hash.digest('hex')!==info.hash) fail('format');
      signal.throwIfAborted();
      await out.close();
      await rename(path,target);
      return target;
    } catch (error) {
      await out.close(); await unlink(path).catch(()=>{}); throw error;
    }
  }
  async start(role,path,approve) {
    const spec=await this.spec(role);
    const signal=this.knowledge.operation.signal;
    if ((await probe(spec,signal)).healthy) return;
    if (this.children.has(role)) fail('busy');
    const file=path ?? spec.model_path;
    if (basename(file).toLowerCase()!==basename(spec.model_path).toLowerCase() || !/\.gguf$/i.test(file)) fail('format');
    if (!await approve(spec.server_binary,file)) fail('cancel');
    signal.throwIfAborted();
    if (this.children.has(role)) fail('busy');
    const args=['-m',file,'--host','127.0.0.1','--port',new URL(spec.base_url).port,'--no-webui',
      '-ngl',String(Number(spec.gpu_layers)||0),'-c',String(Number(spec.ctx)||2048),
      ...(role==='embedding'?['--embedding','--pooling',spec.pooling||'last']:['--rerank','--pooling','rank'])];
    const child=spawn(spec.server_binary,args,{windowsHide:true,stdio:'ignore'});
    this.children.set(role,child);
    const remove=()=>{if (this.children.get(role)===child) this.children.delete(role);};
    child.once('error',remove);
    child.once('exit',remove);
    try {
      for (let i=0;i<120 && this.children.get(role)===child;i++) {
        await delay(1000,undefined,{signal});
        if ((await probe(spec,signal)).healthy && this.children.get(role)===child) return;
      }
      fail('model');
    } catch (error) {child.kill();throw error;}
  }
  stop() { for (const child of this.children.values()) child.kill(); }
}
