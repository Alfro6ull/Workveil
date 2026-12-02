import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const testDirectory = dirname(fileURLToPath(import.meta.url));
export const extensionDist = join(testDirectory, '..', 'dist');

export async function waitFor(check, description) {
  const deadline = Date.now() + 8_000;
  do {
    const result = await check();
    if (result) return result;
    await delay(50);
  } while (Date.now() < deadline);
  assert.fail(description);
}

export async function activeTabId(extensionPage, page) {
  await page.bringToFront();
  return extensionPage.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab?.id;
  });
}

export async function grantActiveTab(context, page, extensionId) {
  await page.bringToFront();
  const browserSession = await context.browser().newBrowserCDPSession();
  try {
    const { targetInfos } = await browserSession.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const target = targetInfos.find((info) => info.url === page.url());
    assert.ok(target, `Chrome should expose the fixture tab target: ${JSON.stringify(targetInfos)}`);
    await browserSession.send('Extensions.triggerAction', {
      id: extensionId,
      targetId: target.targetId,
    });
  } finally {
    await browserSession.detach();
  }
}

export function action(extensionPage, tabId, action) {
  assert.ok(Number.isInteger(tabId), 'Chrome should provide a tab ID');
  return extensionPage.evaluate(
    (message) => chrome.runtime.sendMessage(message),
    { type: 'workveil:action', action, tabId },
  );
}

export async function expectMode(extensionPage, tabId, command, mode) {
  const response = await action(extensionPage, tabId, command);
  assert.equal(response?.ok, true, JSON.stringify(response));
  assert.equal(response.mode, mode);
  return response;
}

export async function openFixture(context, popup, extensionId, url) {
  const page = await context.newPage();
  await page.goto(url);
  await grantActiveTab(context, page, extensionId);
  const id = await activeTabId(popup, page);
  return { page, id, reader: page.locator('dialog[data-workveil-reader]') };
}


export async function startFixtureServer(names, aliases = {}) {
  const fixtures = new Map(await Promise.all(names.map(async (name) => [
    '/' + name,
    await readFile(join(testDirectory, 'fixtures', name)),
  ])));
  for (const [alias, name] of Object.entries(aliases)) fixtures.set('/' + alias, fixtures.get('/' + name));
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    const fixture = fixtures.get(path);
    const type = path.endsWith('.webm') ? 'video/webm' : 'text/html; charset=utf-8';
    if (fixture && type === 'video/webm') {
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
      const start = range ? Number(range[1]) : 0;
      const end = range?.[2] ? Math.min(Number(range[2]), fixture.length - 1) : fixture.length - 1;
      const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes' };
      if (start > end) {
        response.writeHead(416, { ...headers, 'Content-Range': 'bytes */' + fixture.length });
        response.end();
        return;
      }
      if (range) headers['Content-Range'] = `bytes ${start}-${end}/${fixture.length}`;
      response.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 });
      response.end(fixture.subarray(start, end + 1));
      return;
    }
    response.writeHead(fixture ? 200 : 404, { 'Content-Type': type });
    response.end(fixture);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

export async function launchWorkveil(profile, { extension = extensionDist, extraExtensions = [] } = {}) {
  const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'));
  const extensions = [extension, ...extraExtensions].join(',');
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    executablePath: process.env.WORKVEIL_CHROMIUM,
    args: [
      '--enable-unsafe-extension-debugging',
      '--disable-extensions-except=' + extensions,
      '--load-extension=' + extensions,
    ],
  });
  try {
    const worker = context.serviceWorkers()[0]
      ?? await context.waitForEvent('serviceworker', { timeout: 10_000 });
    const { hostname: extensionId } = new URL(worker.url());
    const extensionUrl = 'chrome-extension://' + extensionId + '/';
    return { context, worker, extensionId, extensionUrl, popupUrl: new URL(manifest.action.default_popup, extensionUrl).href };
  } catch (error) {
    await context.close();
    throw error;
  }
}

export function siteRequest(popup, tabId, mode) {
  return popup.evaluate(
    (message) => chrome.runtime.sendMessage(message),
    { type: 'workveil:site', tabId, mode },
  );
}

export async function downloadMarkdown(page, button) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button.click(),
  ]);
  assert.match(download.suggestedFilename(), /\.md$/);
  return readFile(await download.path(), 'utf8');
}

export const exportedMarkdown = (page, reader) => downloadMarkdown(page, reader.locator('[data-reader-export]'));

export async function saveReaderSnapshot(reader) {
  const save = reader.locator('[data-reader-save]');
  await save.click();
  await waitFor(async () => (await save.innerText()) === '已保存', 'The reader should save the snapshot to the library');
}

export async function captureArtifact(target, name) {
  const directory = process.env.WORKVEIL_ARTIFACT_DIR;
  if (!directory) return false;
  await mkdir(directory, { recursive: true });
  await target.screenshot({ path: join(directory, name) });
  return true;
}

export async function disposeBrowserFixture(context, server, scratch) {
  try {
    await context?.close();
  } finally {
    try {
      if (server?.listening) await new Promise((resolve) => server.close(resolve));
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
}
