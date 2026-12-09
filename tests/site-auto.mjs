import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { activeTabId, disposeBrowserFixture, launchWorkveil, siteRequest, startFixtureServer, waitFor } from './browser-harness.mjs';

test('site automation registers, applies to new pages and is removed when switched off', { timeout: 30_000 }, async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'workveil-site-auto-'));
  let server;
  let context;
  try {
    const fixtures = await startFixtureServer(['guide.html']);
    ({ server } = fixtures);
    const browser = await launchWorkveil(join(scratch, 'profile'));
    ({ context } = browser);
    // Fixture artwork has a deliberately unresolvable host. Keep navigation local.
    await context.route('https://example.invalid/**', route => route.abort());
    const { extensionId, popupUrl } = browser;
    const pattern = 'http://127.0.0.1/*';
    const settings = await context.newPage();
    await settings.goto('chrome://extensions/');
    // Record approval for loopback in Chromium's extension settings. Requesting
    // that optional permission below exercises the granted path without a prompt.
    await settings.evaluate(({ id, origin }) => chrome.developerPrivate.addHostPermission(id, origin), {
      id: extensionId,
      origin: pattern,
    });
    await settings.close();

    const popup = await context.newPage();
    await popup.goto(popupUrl);
    const granted = () => popup.evaluate((origin) => chrome.permissions.contains({ origins: [origin] }), pattern);
    const registered = () => popup.evaluate(() => chrome.scripting.getRegisteredContentScripts());
    if (!await granted()) {
      assert.equal(await popup.evaluate((origin) => chrome.permissions.request({ origins: [origin] }), pattern), true);
    }
    assert.equal(await granted(), true);
    const first = await context.newPage();
    await first.goto(fixtures.origin + '/guide.html');
    const firstId = await activeTabId(popup, first);
    assert.deepEqual(await siteRequest(popup, firstId, 'light'), { ok: true, mode: 'light' });
    assert.deepEqual((await registered()).map(({ matches, js }) => ({ matches, js })), [
      { matches: [pattern], js: ['auto.js'] },
    ]);

    const automatic = await context.newPage();
    await automatic.goto(fixtures.origin + '/guide.html?automatic');
    await waitFor(() => automatic.locator('html[data-workveil-mode="light"]').count(), 'A new tab should enter light mode without toolbar activation');
    assert.equal(await automatic.locator('#ad-banner').isVisible(), false);
    const autoId = await activeTabId(popup, automatic);
    assert.deepEqual(await siteRequest(popup, autoId, 'compact'), { ok: true, mode: 'compact' });
    await automatic.reload();
    await waitFor(() => automatic.locator('html[data-workveil-mode="compact"]').count(), 'Reload should apply the saved compact layout');
    assert.deepEqual(await siteRequest(popup, autoId, 'off'), { ok: true, mode: 'off' });
    assert.deepEqual(await registered(), []);
    assert.equal(await granted(), false);

    const original = await context.newPage();
    await original.goto(fixtures.origin + '/guide.html?off');
    await original.waitForLoadState('load');
    assert.equal(await original.locator('html').getAttribute('data-workveil-mode'), null);
    assert.equal(await original.locator('#ad-banner').isVisible(), true);
  } finally {
    await disposeBrowserFixture(context, server, scratch);
  }
});
