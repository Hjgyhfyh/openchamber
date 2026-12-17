import { z } from 'zod';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { rename, mkdir, open, unlink, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDowngrade } from '../updater-check.mjs';

export const repo = 'Hjgyhfyh/openchamber';
export const stable = 'https://github.com/' + repo + '/releases';
export const appId = 'io.github.hjgyhfyh.openchamber.roblox';
export const validVersion = version => z.string().safeParse(version).success &&
  /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(version);

export function authenticate(envelope, key) {
  const { manifest, signature } = envelope;
  const publicKey = createPublicKey(key);
  if (publicKey.asymmetricKeyType !== 'ed25519' ||
      !verify(null, Buffer.from(JSON.stringify(manifest)), publicKey, Buffer.from(signature, 'base64')) ||
      manifest.repository !== repo || manifest.appId !== appId || manifest.target !== 'win32-x64' ||
      !validVersion(manifest.version) || manifest.name !== 'OpenChamber-Roblox-' + manifest.version + '-x64.exe' ||
      !Number.isSafeInteger(manifest.size) || manifest.size < 1 || manifest.size > 2**31 ||
      !/^[a-f0-9]{128}$/.test(manifest.sha512)) throw new Error('Untrusted release');
  return manifest;
}

async function validated(path, manifest) {
  const hash = createHash('sha512');
  let size = 0;
  try {
    for await (const chunk of createReadStream(path)) {
      size += chunk.length;
      hash.update(chunk);
    }
    return size === manifest.size && hash.digest('hex') === manifest.sha512;
  } catch { return false; }
}

export class Updates {
  state = { status: 'idle' };
  constructor({ root, version, key, emit, feed = stable, get = fetch }) {
    Object.assign(this, { root, version, key, emit, feed, get });
    if (!key || !validVersion(version)) this.state.status = 'disabled';
  }
  publish(status, detail = {}) {
    this.state = { status, ...detail };
    this.emit(this.state);
  }
  cancel() { this.controller?.abort(); }

  async check() {
    if (this.controller || this.state.status === 'disabled') return;
    this.controller = new AbortController();
    const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(600000)]);
    const read = async url => {
      const result = await this.get(url, { signal, cache: 'no-store' });
      if (!result.ok) throw new Error('Offline');
      return result;
    };
    try {
      const cache = join(this.root, 'ready.json');
      if (!this.pending) {
        this.publish('checking');
        try {
          const saved = JSON.parse(await readFile(cache, 'utf8'));
          const verified = authenticate(saved, this.key);
          if (verified.version !== this.version && !isDowngrade(verified.version, this.version) &&
              await validated(join(this.root, verified.name), verified)) this.pending = saved;
        } catch { this.pending = null; }
      }
      const release = await (await read(this.feed + '/latest/download/personal.json')).json();
      const manifest = authenticate(release, this.key);
      const { name, size, version } = manifest;
      if (isDowngrade(version, this.version) || (this.pending && isDowngrade(version, this.pending.manifest.version))) {
        throw new Error('Downgrade refused');
      }
      if (version === this.version) return this.publish('current');
      await mkdir(this.root, { recursive: true });
      const path = join(this.root, name);
      if (!await validated(path, manifest)) {
        const response = await read(this.feed + '/download/roblox-v' + version + '/' + name);
        const tmp = path + '.part';
        await unlink(tmp).catch(() => {});
        const file = await open(tmp, 'wx', 0o600);
        let downloaded = 0;
        try {
          for await (const chunk of response.body) {
            signal.throwIfAborted();
            downloaded += chunk.length;
            if (downloaded > size) throw new Error('Oversize');
            await file.writeFile(chunk);
            const percent = Math.floor(downloaded * 100 / size);
            if (this.state.percent !== percent) this.publish('downloading', { version, percent });
          }
        } finally { await file.close(); }
        if (!await validated(tmp, manifest)) throw new Error('Corrupt payload');
        signal.throwIfAborted();
        await rename(tmp, path);
      }
      signal.throwIfAborted();
      await writeFile(cache + '.tmp', JSON.stringify(release), { mode: 0o600 });
      await rename(cache + '.tmp', cache);
      this.pending = release;
      this.publish('ready', { version });
    } catch {
      const status = this.controller.signal.aborted ? 'cancelled' : 'error';
      if (this.pending) this.publish('ready', { version: this.pending.manifest.version, warning: status });
      else this.publish(status);
    } finally { this.controller = null; }
  }

  async installer() {
    const manifest = authenticate(this.pending, this.key);
    const path = join(this.root, manifest.name);
    if (isDowngrade(manifest.version, this.version) || manifest.version === this.version || !await validated(path, manifest)) {
      this.pending = null;
      this.publish('error');
      throw new Error('Installer validation failed');
    }
    return path;
  }
}
