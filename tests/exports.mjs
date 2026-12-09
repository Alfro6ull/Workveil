import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { arch, availableParallelism, cpus, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { action, disposeBrowserFixture, expectMode, launchWorkveil, openFixture, startFixtureServer, waitFor } from './browser-harness.mjs';
import { createStudioCollection } from './studio-regression.mjs';

async function verifySteam(context, popup, extensionId) {
  const url = 'https://store.steampowered.com/app/427520/Factorio/';
  const html = await readFile(new URL('./fixtures/steam-product.html', import.meta.url));
  const route = request => request.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
  await context.route(url, route);
  try {
    const { page, id, reader } = await openFixture(context, popup, extensionId, url);
    await expectMode(popup, id, 'deep', 'deep');
    const table = reader.locator('table').filter({ has: page.locator('caption', { hasText: '页面报价' }) });
    const rows = await table.locator('tr').allTextContents();
    assert(rows.some(row => row.includes('Buy Example Forge') && row.includes('32,--€')));
    assert(rows.some(row => row.includes('Additional content') && row.includes('12,--€')));
    assert(rows.some(row => /采集时间\d{4}-/.test(row)));
    await page.close();
  } finally {
    await context.unroute(url, route);
  }
}

async function verifySubtitles(context, popup, extensionId, origin) {
  const { page, id, reader } = await openFixture(context, popup, extensionId, origin + '/video.html');
  const video = page.locator('#captions-video');
  await page.waitForFunction(() => {
    const source = document.querySelector('#captions-video');
    return source.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      && source.duration >= 6.125 && source.textTracks[0]?.cues?.length === 2;
  });
  assert.deepEqual(await video.evaluate((source) =>
    Array.from(source.textTracks[0].cues, ({ startTime, endTime }) => [startTime, endTime])),
  [[1.25, 3.5], [3.75, 6.125]]);
  const cues = reader.locator('[data-block-kind="subtitle"]');
  await expectMode(popup, id, 'deep', 'deep');
  await cues.nth(1).waitFor();
  assert.equal(await cues.count(), 2);
  assert.match(await cues.nth(0).innerText(), /00:00:01\.250.*00:00:03\.500.*队伍在北门集合/);
  assert.match(await cues.nth(1).innerText(), /00:00:03\.750.*00:00:06\.125.*确认灯号后，进入地下通道/);

  await video.evaluate((source) => {
    source.addEventListener('seeked', () => {
      window.workveilSeekEvent = { time: source.currentTime, paused: source.paused };
    }, { once: true });
  });
  await cues.nth(1).getByRole('button', { name: '定位到字幕' }).click();
  await reader.waitFor({ state: 'detached' });
  const { time, paused } = await waitFor(() => page.evaluate(() => window.workveilSeekEvent),
    'The original media element should emit a native seeked event');
  assert.ok(Math.abs(time - 3.75) <= 0.05, `Native player seek time: ${time}`);
  assert.equal(paused, true);
  assert.equal(await video.evaluate((source) => source.paused), true);

  assert.equal((await action(popup, id, 'select'))?.ok, true);
  await page.locator('#no-captions-video').click();
  const notice = reader.locator('.media-notice');
  await notice.waitFor();
  assert.match(await notice.innerText(), /包含视频，但没有可读取的字幕/);
  assert.equal(await cues.count(), 0);
  await page.close();
}

async function verifyExports(options, directory, t) {
  const { studio } = await createStudioCollection(options);
  await studio.locator('#studio-view').selectOption('workbook');
  await waitFor(async () => (await studio.locator('#studio-entries').getAttribute('data-view')) === 'workbook',
    'Workbook view should be ready to print');
  const printed = join(directory, 'workveil-studio.pdf');
  await studio.locator('#studio-print').waitFor();
  assert.equal(await studio.locator('#studio-print').isEnabled(), true);
  await studio.emulateMedia({ media: 'print' });
  assert.equal(await studio.locator('.sidebar').isVisible(), false);
  assert.equal(await studio.locator('#studio-entries table').isVisible(), true);
  await studio.pdf({ path: printed, format: 'A4', printBackground: true, margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' } });
  assert.equal((await readFile(printed)).subarray(0, 5).toString(), '%PDF-');
  await studio.emulateMedia({ media: 'screen' });
  t.diagnostic(printed);

  for (const format of ['docx', 'xlsx']) {
    await studio.locator('.office-menu summary').click();
    const [download] = await Promise.all([
      studio.waitForEvent('download'),
      studio.locator(`#studio-export-${format}`).click(),
    ]);
    assert.ok(download.suggestedFilename().endsWith('.' + format), download.suggestedFilename());
    const destination = join(directory, 'workveil-studio.' + format);
    await download.saveAs(destination);
    assert.equal((await readFile(destination)).subarray(0, 4).toString('hex'), '504b0304');
    t.diagnostic(destination);
  }
  await studio.close();
}

async function collectFrames(page, popup, id, kind) {
  const samples = [];
  for (let index = 0; index < 20; index++) {
    const enable = index % 2 === 0;
    await page.evaluate(({ actionType, expected }) => {
      const advert = document.querySelector('#ad-banner');
      // The second rAF follows the first opportunity to paint the expected state.
      window.workveilVisibleFrame = new Promise((resolve) => {
        function observe() {
          const root = document.documentElement;
          const isLight = root.getAttribute('data-workveil-mode') === 'compact';
          const cover = root.querySelector('dialog[data-workveil-cover][open]');
          const visibleCover = cover && cover.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2));
          const matches = actionType === 'toggle'
            ? isLight === expected && advert.checkVisibility() !== expected
            : Boolean(visibleCover) === expected;
          if (matches) requestAnimationFrame((time) => resolve(performance.timeOrigin + time));
          else requestAnimationFrame(observe);
        }
        requestAnimationFrame(observe);
      });
    }, { actionType: kind, expected: enable });

    const { issued, state } = await popup.evaluate(async ({ tabId, command }) => {
      const issued = performance.timeOrigin + performance.now();
      const state = await chrome.runtime.sendMessage({ type: 'workveil:action', action: command, tabId });
      return { issued, state };
    }, { tabId: id, command: kind });
    assert.equal(state?.ok, true, JSON.stringify(state));
    if (kind === 'toggle') assert.equal(state.mode, enable ? 'compact' : 'original');
    else assert.equal(state.covered, enable);
    const painted = await page.evaluate(() => window.workveilVisibleFrame);
    assert.ok(painted >= issued, `Frame precedes the command: ${painted - issued} ms`);
    samples.push(painted - issued);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    samplesMs: samples.map((value) => +value.toFixed(1)),
    p95Ms: +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(1),
  };
}

async function benchmark(context, popup, extensionId, origin, directory, t) {
  const { page, id } = await openFixture(context, popup, extensionId, origin + '/guide.html?timing');
  const fixture = await page.evaluate(() => {
    const walker = document.createTreeWalker(document, NodeFilter.SHOW_ALL);
    let nodes = 1;
    while (walker.nextNode()) nodes++;
    return { nodes, elements: document.querySelectorAll('*').length };
  });
  await expectMode(popup, id, 'status', 'original');
  const light = await collectFrames(page, popup, id, 'toggle');
  const cover = await collectFrames(page, popup, id, 'cover');
  const report = {
    browser: `Chromium ${context.browser().version()} (headless)`,
    machine: { cpu: cpus()[0]?.model, architecture: arch(), logicalCpuCount: availableParallelism(), memoryBytes: totalmem(), osRelease: release() },
    fixture: { path: 'guide.html', ...fixture },
    measurement: 'Immediately before the real extension runtime message to the rAF after Chrome first sees the expected DOM and rendered state. Each action alternates enabling and disabling, 20 samples per action after initial injection.',
    light,
    cover,
  };
  const path = join(directory, 'workveil-frame-latency.json');
  await writeFile(path, JSON.stringify(report, null, 2) + '\n');
  t.diagnostic(`${report.browser}; ${report.machine.cpu}; ${fixture.nodes} DOM nodes (${fixture.elements} elements)`);
  t.diagnostic(`Light P95 ${light.p95Ms} ms; cover P95 ${cover.p95Ms} ms; ${path}`);
  await page.close();
}

test('Workveil native subtitles, document exports, and warmed frame latency', { timeout: 90_000 }, async (t) => {
  const scratch = await mkdtemp(join(tmpdir(), 'workveil-exports-'));
  let server;
  let context;
  try {
    const directory = process.env.WORKVEIL_ARTIFACT_DIR || join(scratch, 'artifacts');
    await mkdir(directory, { recursive: true });
    const fixtures = await startFixtureServer(['video.html', 'subtitles-media.webm', 'wiki.html', 'guide.html', 'forum.html']);
    ({ server } = fixtures);
    const browser = await launchWorkveil(join(scratch, 'profile'));
    ({ context } = browser);
    const { extensionId, popupUrl } = browser;
    const popup = await context.newPage();
    await popup.goto(popupUrl);
    const options = { context, popup, extensionId, origin: fixtures.origin };
    await t.test('Steam keeps the base offer and the separate DLC section amount', () => verifySteam(context, popup, extensionId));
    await t.test('timestamps seek the paused native video and absent cues are disclosed', () =>
      verifySubtitles(context, popup, extensionId, fixtures.origin));
    await t.test('Studio prints a PDF and downloads DOCX and XLSX', (exportsTest) => verifyExports(options, directory, exportsTest));
    await t.test('measure separate light and cover command-to-frame samples', (latencyTest) =>
      benchmark(context, popup, extensionId, fixtures.origin, directory, latencyTest));
  } finally {
    await disposeBrowserFixture(context, server, scratch);
  }
});
