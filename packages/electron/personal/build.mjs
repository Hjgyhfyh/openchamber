import { execFileSync } from 'node:child_process';
import { createPublicKey } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile, copyFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const out = join(here, 'build/app');
const version = process.env.PERSONAL_VERSION || JSON.parse(await readFile(join(root, 'package.json'))).version;
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw new Error('Expected stable SemVer');
await mkdir(out, { recursive: true });

const server = await realpath(join(root, 'packages/web/node_modules/@opencode/server'));
const core = await realpath(join(server, '../core'));
const modules = {
  'engine:ai': '@opencode/ai',
  'engine:chat': '@opencode/ai/providers/openai-compatible',
  'engine:mcp': '@modelcontextprotocol/client',
};
const engine = { name: 'opencode', setup(build) {
  build.onResolve({ filter: /^engine:/ }, ({ path }) => ({ path: Bun.resolveSync(modules[path], core) }));
} };
async function bundle(opts) {
  const result = await Bun.build({
    target: 'node', outdir: out, format: 'esm', naming: '[name].[ext]', plugins: [engine],
    define: { 'process.env.NODE_ENV': '"production"' }, ...opts,
  });
  if (!result.success) throw new AggregateError(result.logs, 'Personal desktop build failed');
}
if (process.argv.includes('--test')) {
  await bundle({ entrypoints: [join(here, 'runtime.cases.mjs')], outdir: join(here, 'build/test') });
} else {
  const key = process.env.PERSONAL_PUBLIC_KEY || '';
  if (key && (!/^-----BEGIN PUBLIC KEY-----[\s\S]+-----END PUBLIC KEY-----\s*$/.test(key) ||
      key.includes('PRIVATE KEY') || createPublicKey(key).asymmetricKeyType !== 'ed25519')) {
    throw new Error('PERSONAL_PUBLIC_KEY must contain only an Ed25519 SPKI public key');
  }
  const fixture = process.argv.includes('--ab') && process.env.GITHUB_ACTIONS === 'true' && process.env.PERSONAL_RELEASE !== '1';
  const feed = fixture ? process.env.PERSONAL_AB : '';
  if (fixture && !/^http:\/\/127\.0\.0\.1:\d+$/.test(feed)) throw new Error('Invalid test feed');
  if (process.env.PERSONAL_RELEASE === '1' && !key) throw new Error('Missing public signing key');
  await bundle({ entrypoints: [join(here, 'main.mjs')], external: ['electron'],
    define: { PERSONAL_PUBLIC_KEY: JSON.stringify(key), PERSONAL_AB:JSON.stringify(feed) } });
  execFileSync('node', [join(here, 'renderer.mjs')], { cwd: root, stdio: 'inherit' });
  for (const name of ['index.html', 'preload.cjs']) await copyFile(join(here, name), join(out, name));
  await writeFile(join(out, 'package.json'), JSON.stringify({
    name: 'openchamber-roblox', productName: 'OpenChamber Roblox', version, type: 'module',
    description: 'Personal MCP desktop', author: 'Hjgyhfyh', main: 'main.js',
  }));
}
