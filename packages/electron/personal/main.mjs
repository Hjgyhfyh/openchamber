import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, powerMonitor, safeStorage, shell } from 'electron';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFile, stat } from 'node:fs/promises';
import { remoteProfiles } from '../../web/server/personal/bridge.mjs';
import { mkdirSync } from 'node:fs';
import { isString } from '../../web/server/lib/shared/object-guards.ts';
import { Profile } from '../../web/server/personal/storage.mjs';
import { importArchive } from '../../web/server/personal/archive.mjs';
import { Weights } from '../../web/server/personal/weights.mjs';
import { Knowledge } from '../../web/server/personal/knowledge.mjs';
import { Runtime } from '../../web/server/personal/runtime.mjs';
import { errorCode, fail } from '../../web/server/personal/boundary.mjs';
import { Updates, appId, repo } from './update.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(app.getPath('appData'), 'OpenChamber Roblox');
app.setName('OpenChamber Roblox');
app.setPath('userData', root);
app.setAppUserModelId(appId);
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(start);

function start() {
  mkdirSync(root, { recursive: true });
  const secure = safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
  const profile = new Profile(join(root, 'personal.sqlite'), secure ? safeStorage : undefined);
  const index = join(here, 'index.html');
  const win = new BrowserWindow({
    width: 1366, height: 850, minWidth: 850, minHeight: 580, backgroundColor: '#14161a',
    webPreferences: { preload: join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false,
      webviewTag: false, devTools: !app.isPackaged },
  });
  const bringForward = () => { if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
  app.on('second-instance', bringForward);
  const emit = item => {
    if (win.isDestroyed()) return;
    win.webContents.send('personal:event', item);
    if (item.kind === 'end' && !win.isFocused() && Notification.isSupported()) {
      const notification = new Notification({ title: app.name, body: item.status === 'ok' ? 'Ответ готов' : 'Задача остановлена' });
      notification.on('click', () => { bringForward(); win.webContents.send('personal:event', { kind: 'open', session: item.session }); });
      notification.show();
    }
  };
  const openOAuth = async raw => {
    let url;
    try { url = new URL(raw); } catch { fail('url'); }
    const loopback = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if (url.username || url.password || url.hash || url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) fail('url');
    await shell.openExternal(url.href);
  };
  const runtime = new Runtime(profile, emit, openOAuth);
  const knowledge = new Knowledge(root, profile, emit);
  const weights = new Weights(knowledge);
  app.on('will-quit',() => weights.stop());
  const approve = async (message,detail) => (await dialog.showMessageBox(win,{
    type:'question',buttons:['Отмена','Продолжить'],defaultId:0,cancelId:0,message,detail,
  })).response===1;
  const updates = new Updates({ feed: PERSONAL_AB || undefined, root: join(root,'updates'), version: app.getVersion(),
    key: process.platform === 'win32' && process.arch === 'x64' ? PERSONAL_PUBLIC_KEY : '',
    emit: state => emit({ kind: 'update', state }) });
  let installing = false, deferred = false, operations = 0, quitting = false;
  const busy = () => operations > 0 || runtime.busy || runtime.checking.size > 0;
  const install = async () => {
    if (busy() || installing) fail('busy');
    installing = true;
    try {
      const file = await updates.installer();
      if (busy()) fail('busy');
      win.webContents.session.flushStorageData();
      profile.db.exec('PRAGMA wal_checkpoint(FULL)');
      const child = spawn(file, ['/S','--updated','--force-run'], { detached: true, stdio: 'ignore', windowsHide: true });
      await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      child.unref();
      quitting = true;
      app.quit();
    } catch (error) {
      installing = false;
      deferred = false;
      emit({ kind: 'failure', status: 'install' });
      throw error;
    }
  };
  win.on('close', e => {
    if (quitting) return;
    if (busy() || installing) { e.preventDefault(); emit({ kind: 'failure', status: 'busy' }); return; }
    if (deferred) { e.preventDefault(); void install().catch(() => {}); }
  });
  app.on('window-all-closed', () => app.quit());
  const choose = async directory => {
    const result = await dialog.showOpenDialog(win, { properties: [directory ? 'openDirectory' : 'openFile'],
      filters: directory ? [] : [{ name: 'SQLite', extensions: ['db', 'sqlite', 'sqlite3'] }] });
    if (result.canceled) fail('cancel');
    return result.filePaths[0];
  };
  async function handle(name, data) {
    switch (name) {
      case 'state': return { ...runtime.state(), update: updates.state, version: app.getVersion() };
      case 'remoteProfiles': {
        const { canceled, filePaths } = await dialog.showOpenDialog(win, {
          properties: ['openFile'], filters: [{ name: 'OpenCode', extensions: ['json', 'jsonc'] }],
        });
        if (canceled) fail('cancel');
        const info = await stat(filePaths[0]);
        if (!info.isFile() || info.size > 2 * 1024 * 1024) fail('schema');
        return remoteProfiles(await readFile(filePaths[0], 'utf8'), profile);
      }
      case 'archive': {
        const source = await choose(false);
        if (runtime.busy) fail('busy');
        return importArchive(profile, root, source);
      }
      case 'detect': return knowledge.detect();
      case 'disconnectRag': weights.stop(); return knowledge.disconnect();
      case 'folder': {
        const path = await choose(true);
        const { response } = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Отмена','Доверяю установке'],
          message: 'При поиске или сборке запустится Python из выбранной папки Executor RAG.', detail: path, cancelId: 0 });
        if (response !== 1) fail('cancel');
        return knowledge.detect(path);
      }
      case 'database': return knowledge.detect(undefined, await choose(false));
      case 'restore': return knowledge.prepare(true);
      case 'index': return knowledge.prepare(false, await choose(true));
      case 'ragRecover': return knowledge.prepare(false,{cached:true});
      case 'build': return knowledge.prepare(false);
      case 'search': return isString(data) ? knowledge.search(data) : knowledge.search(data.query,data.profile,data.automatic===true);
      case 'ragWeight': {
        const {role,action,repo}=data;
        const connection=knowledge.connection;
        if (!connection?.data) fail('database');
        let path;
        if (action==='choose') {
          const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'GGUF',extensions:['gguf']}]});
          if (result.canceled) fail('cancel');
          path=result.filePaths[0];
        } else if (action==='download') path=await weights.download(role,repo,info =>
          approve('Загрузить модель с Hugging Face?',info.file+' · '+info.size+' B · '+info.license+'\n'+info.url+'\nSHA-256 '+info.hash));
        else if (action!=='start') fail('denied');
        if (knowledge.connection!==connection) fail('stale');
        return weights.start(role,path,(binary,file) => approve('Запустить локальную модель?',binary+'\n'+file));
      }
      case 'ragPrompts': return knowledge.prompts();
      case 'ragInfo': return knowledge.details();
      case 'ragUpdate': return knowledge.update(data);
      case 'ragPause': return knowledge.pause();
      case 'ragResume': return knowledge.resume();
      case 'ragStop': return knowledge.cancel();
      case 'ragRollback': return knowledge.rollback();
      case 'ragDashboard': {
        const url=knowledge.connection?.url;
        if (!url || !/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) fail('denied');
        return shell.openExternal(url+'/dashboard');
      }
      case 'ragExport': {
        const result=await dialog.showSaveDialog(win,{defaultPath:'executor-rag-copy.db',filters:[{name:'SQLite',extensions:['db']}]});
        if (result.canceled) fail('cancel');
        return knowledge.exportTo(result.filePath);
      }
      case 'source': return shell.openExternal('https://github.com/' + repo);
      case 'check': return updates.check();
      case 'cancel': return updates.cancel();
      case 'later': deferred = Boolean(updates.pending); return;
      default: return runtime.action(name, data);
    }
  }
  const wc = win.webContents;
  Menu.setApplicationMenu(null);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', e => e.preventDefault());
  wc.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  ipcMain.handle('personal:action', async (event, name, data) => {
    if (event.sender !== wc || !event.senderFrame || event.senderFrame !== wc.mainFrame ||
        event.senderFrame.url !== pathToFileURL(index).href || installing) return { error: 'denied' };
    try {
      if (name === 'install') { await install(); return {}; }
      operations++;
      try { return { value: await handle(name, data) }; }
      finally { operations--; }
    } catch (error) { return { error: errorCode(error) }; }
  });
  const refreshQuota = () => runtime.action('quota').then(() => emit({ kind: 'refresh' })).catch(() => {});
  win.on('focus', refreshQuota);
  const resume = () => {
    void updates.check();
    void refreshQuota();
  };
  powerMonitor.on('resume', resume);
  setInterval(resume, 4 * 60 * 60 * 1000).unref();
  void win.loadFile(index).then(async () => {
    if (PERSONAL_AB) {
      const { exercise } = await import('./ab-probe.mjs');
      await exercise({ win, root, version:app.getVersion(), profile, updates, later:() => handle('later') });
    } else resume();
  });
}
