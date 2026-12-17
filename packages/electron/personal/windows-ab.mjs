import { generateKeyPairSync } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { copyFile, mkdtemp, readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { seal } from './sign.mjs';

if (process.platform !== 'win32' || process.arch !== 'x64' || process.env.GITHUB_ACTIONS !== 'true') {
  throw new Error('Run only on a fresh Windows x64 Actions VM');
}
const here = fileURLToPath(new URL('.',import.meta.url));
const dir = await mkdtemp(join(tmpdir(),'roblox-ab-'));
const release = join(here,'build','release');
const b = 'OpenChamber-Roblox-1.0.1-x64.exe';
let downloads = 0;
const server = createServer((req,res) => {
  if (req.url === '/latest/download/personal.json') createReadStream(join(dir, 'personal.json')).pipe(res);
  else if (req.url === '/download/roblox-v1.0.1/' + b) {
    downloads++;
    createReadStream(join(dir, b)).pipe(res);
  } else res.writeHead(404).end();
});
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const key = publicKey.export({ format:'pem', type:'spki' });
await new Promise(resolveListen => server.listen(0,'127.0.0.1',resolveListen));
const feed = 'http://127.0.0.1:' + server.address().port;
const install = resolve(process.env.LOCALAPPDATA,'Programs','openchamber-roblox');
const report = join(process.env.APPDATA,'OpenChamber Roblox','ab.json');
async function pack(version) {
  const env = { ...process.env, PERSONAL_VERSION:version, PERSONAL_PUBLIC_KEY:key, PERSONAL_AB:feed };
  execFileSync('bun',['build.mjs','--ab'],{ cwd:here, env, stdio:'inherit' });
  execFileSync(process.execPath,['package.mjs','--win'],{ cwd:here, env, stdio:'inherit' });
  const name = 'OpenChamber-Roblox-' + version + '-x64.exe';
  await copyFile(join(release,name),join(dir,name));
  return join(dir,name);
}
try {
  const a = await pack('1.0.0');
  await pack('1.0.1');
  await copyFile(join(release,'latest.yml'),join(dir,'latest.yml'));
  await seal(dir,'1.0.1',key,privateKey);
  execFileSync(a,['/S','/D=' + install],{ timeout:120000 });
  const exe = join(install, 'OpenChamber Roblox.exe');
  await stat(exe);
  const child = spawn(exe, [], { stdio:'inherit' });
  child.unref();
  const until = Date.now() + 180000;
  let result;
  while (Date.now() < until) {
    await wait(1000);
    result = await readFile(report,'utf8').then(JSON.parse).catch(() => null);
    if (result?.version === '1.0.1') break;
  }
  if (result?.version !== '1.0.1' || !result.history || !result.setting || !result.deferred || downloads !== 1) {
    throw new Error('A/B failed: ' + JSON.stringify({result, downloads}));
  }
  console.info('Installed A, deferred a verified B, restarted B with history and settings, one download');
} finally { server.close(); }
