import { app } from 'electron';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const profile = mkdtempSync(join(tmpdir(), 'openchamber-roblox-ui-'));
app.setPath('appData', profile);
app.setPath('sessionData', profile);
const attempted = [];
globalThis.fetch = async input => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname !== 'github.com') attempted.push(url.hostname);
  throw new Error('Offline');
};

async function exercise(page) {
  const run = script => page.executeJavaScript(script);
  const wait = async condition => {
    const deadline = Date.now() + 10000;
    while (!await run('Boolean(' + condition + ')')) {
      assert.ok(Date.now() < deadline, 'Timed out waiting for ' + condition);
      await delay(50);
    }
  };

  await wait("document.querySelector('dialog[open] footer button')");
  const fieldLabels = await run("Array.from(document.querySelectorAll('dialog .connection-fields .connection-field>span'), node => node.textContent.trim())");
  assert.deepEqual(fieldLabels, ['Имя профиля','Адрес HTTP MCP','Способ входа']);
  assert.equal(await run("document.querySelector('dialog select')?.value"), 'oauth');
  assert.equal(await run("Boolean(document.querySelector('dialog .connection-section .connection-secret'))"), false);
  assert.match(await run("document.querySelector('dialog').innerText"), /вручную создавать клиент и копировать Bearer-токен не нужно/);
  if (process.env.PERSONAL_SHOTS) {
    await wait("document.querySelector('dialog .connection-fields input')?.getBoundingClientRect().width > 0");
    await run("document.querySelector('dialog .connection-section').scrollIntoView({block:'start'})");
    await delay(350);
    await mkdir(process.env.PERSONAL_SHOTS, { recursive:true });
    await writeFile(join(process.env.PERSONAL_SHOTS,'connections-oauth.png'), (await page.capturePage()).toPNG());
  }
  await run("document.querySelector('dialog footer button').click()");
  await wait("!document.querySelector('dialog')");
  for (const selector of [
    '[data-titlebar-left-controls] [data-sidebar-toggle]',
    '[data-left-sidebar] [data-session-search-input]',
    '[data-theme-part=icon-rail]',
    '[data-theme-part=header]',
    '[data-workspace-chat] [data-chat-column=main] [data-composer-bound] [data-composer-slot] [data-theme-part=composer] [data-chat-input] .cm-content',
  ]) {
    assert.equal(await run(`document.querySelectorAll('${selector}').length`), 1, selector);
  }
  assert.doesNotMatch(await run('document.body.innerText'), /github|worktree|терминал|\bgit\b/i);
  await run(`Array.from(document.querySelectorAll('[data-left-sidebar] button')).find(e => e.textContent.trim() === 'Беседа').click()`);
  await wait("document.querySelector('input[type=search][aria-label=\"Найти модель\"]')");
  await run(`document.querySelector('[data-theme-part=icon-rail] [aria-label="RAG"]').click()`);
  await wait("document.querySelector('[data-context-panel]')");
  await run("document.querySelector('.cm-content').focus()");
  await page.insertText('Draft text');
  await wait("document.querySelector('.cm-content').innerText.trim() === 'Draft text'");
  await run(`{
    window.submissions = 0;
    document.addEventListener('submit', event => { event.preventDefault(); window.submissions++ }, true);
    document.querySelector('[aria-label="Найти модель"]').focus();
    void 0;
  }`);
  await page.insertText('deep');
  page.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  page.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  const drop = () => run(`{
    const list = new DataTransfer();
    list.items.add(new File(['Detached text'], 'small.txt', { type: 'text/plain' }));
    const editor = document.querySelector('.cm-content');
    const { x, y } = editor.getBoundingClientRect();
    editor.dispatchEvent(new DragEvent('drop', {
      bubbles: true, cancelable: true, dataTransfer: list, clientX: x + 5, clientY: y + 5,
    }));
  }`);
  await drop();
  await wait("document.querySelector('.attachments button')");
  assert.equal(await run('window.submissions'), 0);
  await run("document.querySelector('.attachments button').click()");
  await wait("!document.querySelector('.attachments')");
  assert.equal(await run("document.querySelector('.cm-content').innerText.trim()"), 'Draft text');
  await run(`Array.from(document.querySelectorAll('button')).find(e => e.textContent.trim() === 'Что увидит модель').click()`);
  await wait("document.querySelector('dialog[open] section pre')");
  const entries = await run("Array.from(document.querySelectorAll('dialog section pre'), e => JSON.parse(e.textContent))");
  const expected = [{ role: 'user', content: 'Draft text' }];
  assert.deepEqual(entries.filter(entry => entry.role), expected);
  const click = title => run(`Array.from(document.querySelectorAll('button')).find(e => e.textContent.trim() === '${title}').click()`);
  await click('Вернуться');
  await wait("!document.querySelector('dialog')");
  await drop();
  await wait("document.querySelector('.attachments button')");
  await click('Что увидит модель');
  await wait("document.querySelector('dialog[open] section button')");
  assert.match(await run("document.querySelector('dialog section pre').textContent"), /Detached text/);
  await click('Исключить small.txt');
  await wait("document.querySelector('dialog')?.textContent.includes('Исключено вами')");
  await click('Запрос целиком');
  const body = await run("JSON.parse(document.querySelector('dialog pre').textContent)");
  assert.deepEqual(body.messages, expected);
  assert.ok(!body.tools?.length);
  await click('Диагностика');
  assert.doesNotMatch(await run("document.querySelector('dialog pre').textContent"), /Draft text|Detached text|small.txt/);
  assert.deepEqual(attempted, []);
}

const fail = error => {
  console.error(error);
  app.exit(1);
};
setTimeout(() => fail(new Error('Desktop startup timed out')), 45000).unref();
app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', () => {
    exercise(win.webContents).then(() => {
      console.log('Passed Connections OAuth fields, desktop layout, model search, attachment removal and first conversation preview.');
      app.exit(0);
    }, fail);
  });
});
await import(new URL('./build/app/main.js', import.meta.url).href);
