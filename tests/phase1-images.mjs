import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  activeTabId, disposeBrowserFixture, expectMode, grantActiveTab, launchWorkveil,
  startFixtureServer, waitFor,
} from './browser-harness.mjs';

test('Workveil Phase 1 image folding and restoration', { timeout: 120_000 }, async (t) => {
  const scratch = await mkdtemp(join(tmpdir(), 'workveil-phase1-images-'));
  let context;
  let server;
  try {
    const fixture = await startFixtureServer(['guide.html']);
    server = fixture.server;
    const browser = await launchWorkveil(join(scratch, 'profile'));
    context = browser.context;
    const page = await context.newPage();
    const popup = await context.newPage();
    await page.goto(fixture.origin + '/guide.html');
    await grantActiveTab(context, page, browser.extensionId);
    await popup.goto(browser.popupUrl);
    const tabId = await activeTabId(popup, page);

    const oversized = page.locator('#oversized-image');
    const oversizedShell = page.locator('#oversized-image-shell');
    const originalDisplay = await oversized.evaluate(image => ({
      value: image.style.getPropertyValue('display'),
      priority: image.style.getPropertyPriority('display'),
      hidden: image.hasAttribute('hidden'),
    }));
    const originalBackground = await page.locator('#css-background-banner')
      .evaluate(node => getComputedStyle(node).backgroundImage);

    await t.test('folds decorative images without destroying DOM or nearby controls', async () => {
      await expectMode(popup, tabId, 'light', 'light');
      assert.equal(await oversized.isVisible(), false);
      assert.equal(await oversized.evaluate(image => getComputedStyle(image).display), 'none');
      assert.equal(await oversized.evaluate(image => image.style.getPropertyValue('display')), originalDisplay.value);
      assert.equal(await oversized.evaluate(image => image.style.getPropertyPriority('display')), originalDisplay.priority);
      assert.ok(await oversizedShell.evaluate(node => node.getBoundingClientRect().height < 60));
      assert.equal(await page.locator('#image-link [data-workveil-image-label]').innerText(), '前往地下水道');
      assert.equal(await page.locator('#image-button [data-workveil-image-label]').innerText(), '标记营地');
      assert.equal(await page.locator('#decorative-title [data-workveil-decorative-emoji]').count(), 2);
      assert.equal(await page.locator('#route-table').isVisible(), true);
    });

    const lateImage = page.locator('#late-image');
    await t.test('delayed image loader remains clickable and attachment can be opened', async () => {
      const loader = page.locator('#load-late-image');
      await loader.scrollIntoViewIfNeeded();
      const hit = await loader.evaluate(button => {
        const rect = button.getBoundingClientRect();
        const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return {
          targetTag: target?.tagName ?? null,
          targetId: target?.id ?? null,
          targetClass: typeof target?.className === 'string' ? target.className : '',
          pointerEvents: target ? getComputedStyle(target).pointerEvents : null,
          receivesHit: Boolean(target && (target === button || button.contains(target))),
        };
      });
      assert.equal(hit.receivesHit, true, `Delayed-image loader is blocked: ${JSON.stringify(hit)}`);
      await loader.click({ timeout: 5_000 });
      const trigger = page.getByRole('button', { name: /延迟设置来源的示意图/ });
      await waitFor(() => trigger.isVisible(), 'Delayed image should receive an attachment control');
      assert.equal(await lateImage.isVisible(), false);
      assert.equal(await lateImage.getAttribute('src'), null);
      await trigger.click({ timeout: 5_000 });
      await waitFor(async () => Boolean(await lateImage.getAttribute('src')), 'Opening attachment should promote lazy source');
      assert.equal(await lateImage.getAttribute('src'), await lateImage.getAttribute('data-lazy-src'));
      assert.equal(await lateImage.isVisible(), true);
      await trigger.click({ timeout: 5_000 });
      assert.equal(await lateImage.getAttribute('data-workveil-attachment'), 'closed');
    });

    await t.test('exiting light mode restores original image and background state', async () => {
      await expectMode(popup, tabId, 'toggle', 'original');
      assert.equal(await oversized.isVisible(), true);
      assert.equal(await oversized.evaluate(image => image.style.getPropertyValue('display')), originalDisplay.value);
      assert.equal(await oversized.evaluate(image => image.style.getPropertyPriority('display')), originalDisplay.priority);
      assert.equal(await oversized.evaluate(image => image.hasAttribute('hidden')), originalDisplay.hidden);
      assert.equal(await page.locator('#css-background-banner')
        .evaluate(node => getComputedStyle(node).backgroundImage), originalBackground);
      assert.equal(await lateImage.count(), 1);
      assert.equal(await lateImage.getAttribute('src'), null);
      assert.equal(await lateImage.isVisible(), true);
    });

    await t.test('the page can change its own display and hidden state while an attachment is folded', async () => {
      await expectMode(popup, tabId, 'light', 'light');
      await lateImage.evaluate(image => image.style.setProperty('display', 'grid', 'important'));
      assert.equal(await lateImage.evaluate(image => getComputedStyle(image).display), 'none');
      await lateImage.evaluate(image => image.setAttribute('hidden', 'until-found'));
      const trigger = page.getByRole('button', { name: /延迟设置来源的示意图/ });
      await waitFor(async () => await trigger.count() === 0, 'A natively hidden image should lose its attachment');
      await expectMode(popup, tabId, 'toggle', 'original');
      assert.equal(await lateImage.getAttribute('hidden'), 'until-found');
      assert.equal(await lateImage.evaluate(image => image.style.getPropertyValue('display')), 'grid');
      assert.equal(await lateImage.evaluate(image => image.style.getPropertyPriority('display')), 'important');
    });
  } finally {
    await disposeBrowserFixture(context, server, scratch);
  }
});
