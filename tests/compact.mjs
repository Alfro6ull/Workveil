import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  captureArtifact, disposeBrowserFixture, expectMode, launchWorkveil, openFixture, startFixtureServer, waitFor,
} from './browser-harness.mjs';

test('compact layout folds layered banners and portrait cards without losing their content', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'workveil-compact-'));
  let context;
  let server;
  try {
    const fixture = await startFixtureServer(['compact.html']);
    server = fixture.server;
    const app = await launchWorkveil(join(scratch, 'profile'));
    context = app.context;
    const popup = await context.newPage();
    await popup.goto(app.popupUrl);
    const { page, id } = await openFixture(context, popup, app.extensionId, fixture.origin + '/compact.html');
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const banner = page.locator('#banner');
    const pin = page.locator('#pin-image');
    const imageNode = await pin.elementHandle();
    const height = target => target.evaluate(node => node.getBoundingClientRect().height);
    const style = (selector, property) => page.locator(selector).evaluate((node, key) => getComputedStyle(node)[key], property);
    const original = await page.locator('main').innerHTML();
    const pinHeight = await height(page.locator('.pin'));
    assert.equal(await height(banner), 250);
    await popup.reload();
    const primary = popup.getByRole('button', { name: '标准紧凑', exact: true });
    await waitFor(() => primary.isEnabled(), 'The toolbar should offer compact layout');
    // Keep the source tab active as it would be with a toolbar popup.
    await primary.evaluate(button => button.click());
    await page.locator('html[data-workveil-mode="compact"]').waitFor();

    assert.equal(await page.locator('h1').innerText().then(text => text.trim()), '路线资料');
    assert.match(await page.locator('.card p').first().innerText(), /🎮/);
    assert.equal(await style('[role="alert"] strong', 'color'), 'rgb(178, 34, 34)');
    assert.equal(await style('.tint', 'color'), await style('.card p:first-of-type', 'color'));
    assert.equal(await style('.index-nav a', 'color'), 'rgb(39, 87, 65)');
    assert.equal(await style('.index-nav a', 'backgroundColor'), 'rgb(251, 250, 245)');
    assert.equal(await style('.index-nav b', 'color'), 'rgb(33, 59, 48)');
    assert.equal(await style('.index-nav ul', 'backgroundColor'), 'rgb(251, 250, 245)');
    assert.equal(await style('.card', 'backgroundImage'), 'none');
    assert.ok(parseFloat(await style('.card', 'paddingTop')) < 12);
    assert.ok(await height(banner) < 65);
    assert.ok(await height(page.locator('.pin')) < pinHeight / 2);
    assert.equal(await page.locator('figcaption').isVisible(), true);
    assert.match(await page.locator('#parameters').innerText(), /北线\s+12 千帕/);
    await page.getByRole('link', { name: '入口参数' }).click();
    assert.equal(new URL(page.url()).hash, '#parameters');

    const preview = banner.getByRole('button', { name: /北线全景/ });
    await preview.click();
    assert.equal(await banner.locator('img').isVisible(), true);
    await preview.press('Escape');
    assert.equal(await banner.locator('img').isVisible(), false);
    assert.equal(await preview.evaluate(button => button === document.activeElement), true);
    const pinTrigger = page.locator('.pin').getByRole('button', { name: /水泵剖面图/ });
    await pinTrigger.click();
    assert.equal(await pin.isVisible(), true);
    await pinTrigger.click();
    const slides = page.getByRole('button', { name: '展开轮播图' });
    assert.equal(await page.locator('.slides-frame').isVisible(), false);
    await slides.click();
    assert.match(await style('.slide-art', 'backgroundImage'), /url\(/);
    assert.equal(await page.getByRole('button', { name: '下一张' }).isVisible(), true);
    assert.equal(await page.locator('.carousel a').getAttribute('href'), '#parameters');
    await page.getByRole('button', { name: '收起轮播图' }).press('Escape');
    assert.equal(await slides.evaluate(button => button === document.activeElement), true);
    assert.equal(await page.locator('.slides-frame').isVisible(), false);
    await page.getByLabel('备注').fill('已核对');
    await page.getByRole('button', { name: '标记已读' }).click();
    await page.getByRole('button', { name: '已标记' }).waitFor();

    await page.setViewportSize({ width: 390, height: 780 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await expectMode(popup, id, 'light', 'light');
    assert.equal(await style('.card', 'paddingTop'), '36px');
    assert.equal(await slides.count(), 0);
    assert.equal(await pin.isVisible(), false);
    await expectMode(popup, id, 'toggle', 'original');
    assert.equal(await style('.index-nav ul', 'backgroundColor'), 'rgba(31, 31, 31, 0.8)');
    assert.equal(await style('.index-nav b', 'color'), 'rgb(255, 255, 255)');
    assert.equal(await height(banner), 250);
    assert.equal(await height(page.locator('.pin')), pinHeight);
    assert.equal(await pin.isVisible(), true);
    assert.equal(await imageNode.evaluate(node => node === document.querySelector('#pin-image')), true);
    assert.equal(await page.getByLabel('备注').inputValue(), '已核对');
    assert.equal(await page.locator('main').innerHTML(), original.replace('>标记已读<', '>已标记<'));
    assert.deepEqual(errors, []);
    await expectMode(popup, id, 'compact', 'compact');
    await page.evaluate(() => window.scrollTo(0, 0));
    await captureArtifact(page, 'compact-narrow.png');
  } finally {
    await disposeBrowserFixture(context, server, scratch);
  }
});
