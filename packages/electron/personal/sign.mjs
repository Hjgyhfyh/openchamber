import { createHash, sign } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyUpdateManifest } from '../scripts/verify-update-manifest.mjs';
import { appId, repo, authenticate, validVersion } from './update.mjs';

export async function seal(directory, version, publicKey, privateKey) {
  if (!validVersion(version)) throw new Error('Expected stable SemVer');
  const name = 'OpenChamber-Roblox-' + version + '-x64.exe';
  const installer = join(directory, name);
  verifyUpdateManifest({ manifestPath: join(directory, 'latest.yml'), artifactPaths: [installer], expectedVersion: version });
  const bytes = await readFile(installer);
  if (bytes.toString('ascii', 0, 2) !== 'MZ') throw new Error('Expected Windows executable');
  if (!privateKey || !publicKey) throw new Error('Set PERSONAL_PRIVATE_KEY and PERSONAL_PUBLIC_KEY before staging a release');
  const manifest = { appId, repository: repo, target: 'win32-x64', version, name,
    size: bytes.length, sha512: createHash('sha512').update(bytes).digest('hex') };
  const signature = sign(null, Buffer.from(JSON.stringify(manifest)), privateKey).toString('base64');
  const envelope = { manifest, signature };
  authenticate(envelope, publicKey);
  await writeFile(join(directory,'personal.json'), JSON.stringify(envelope));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await seal(fileURLToPath(new URL('./build/release/', import.meta.url)), process.env.PERSONAL_VERSION,
    process.env.PERSONAL_PUBLIC_KEY, process.env.PERSONAL_PRIVATE_KEY);
}
