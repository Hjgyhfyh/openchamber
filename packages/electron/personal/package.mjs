import { mkdtemp, copyFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { build, Platform, Arch } from 'electron-builder';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appId, repo } from './update.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const windows = process.argv.includes('--win');
const target = windows ? Platform.WINDOWS : Platform.LINUX;
const dir = process.argv.includes('--dir');
const [owner, repository] = repo.split('/');
const projectDir = await mkdtemp(join(tmpdir(), 'openchamber-roblox-'));
const files = ['main.js','renderer.js','renderer.css','index.html','preload.cjs','package.json'];
await mkdir(join(projectDir, 'node_modules'));
for (const name of files) await copyFile(join(root,'build/app',name), join(projectDir,name));
await build({
  projectDir,
  targets: target.createTarget(dir ? 'dir' : windows ? 'nsis' : 'dir', Arch.x64),
  publish: 'never',
  config: {
    appId, productName: 'OpenChamber Roblox',
    electronVersion: require('electron/package.json').version,
    directories: { output: join(root, 'build/release'), buildResources: join(root,'../resources/icons') },
    files,
    asar: true,
    win: { icon: 'icon.ico', target: ['nsis'] },
    nsis: { oneClick: true, perMachine: false, shortcutName: 'OpenChamber Roblox',
      artifactName: 'OpenChamber-Roblox-${version}-x64.exe', differentialPackage: true },
    publish: [{ provider:'github', owner, repo:repository, releaseType:'draft' }],
  },
});
