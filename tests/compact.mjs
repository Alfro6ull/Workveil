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

    assert.equal(await page.locator('[data-workveil-workspace]').getByRole('heading', { level: 1 }).innerText(), '路线资料');
    assert.match(await page.locator('.card p').first().innerText(), /🎮/);
    assert.equal(await style('[role="alert"] strong', 'color'), 'rgb(178, 34, 34)');
    assert.equal(await style('.tint', 'color'), await style('.card p:first-of-type', 'color'));
    assert.equal(await style('.index-nav a', 'color'), 'rgb(37, 91, 145)');
    assert.equal(await style('.index-nav a', 'backgroundColor'), 'rgba(0, 0, 0, 0)');
    assert.equal(await style('.index-nav b', 'color'), 'rgb(35, 51, 71)');
    assert.equal(await style('.index-nav ul', 'backgroundColor'), 'rgb(255, 255, 255)');
    assert.equal(await style('.card', 'backgroundImage'), 'none');
    const cardPadding = parseFloat(await style('.card', 'paddingTop'));
    assert.ok(cardPadding >= 14 && cardPadding < 36, 'Text cards should retain room around the text');
    const bodySize = parseFloat(await style('.card p:first-of-type', 'fontSize'));
    assert.ok(parseFloat(await style('.card p:first-of-type', 'lineHeight')) >= bodySize * 1.6);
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

test('compact mode reflows only cramped regions and keeps gallery actions inside the card', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'workveil-density-'));
  let context;
  let server;
  try {
    const fixture = await startFixtureServer(['compact-density.html']);
    server = fixture.server;
    const app = await launchWorkveil(join(scratch, 'profile'));
    context = app.context;
    const popup = await context.newPage();
    await popup.goto(app.popupUrl);
    const { page, id } = await openFixture(context, popup, app.extensionId, fixture.origin + '/compact-density.html');
    const main = page.locator('main');
    const nav = page.locator('#topics');
    const table = page.getByRole('table', { name: '日程参数' });
    const grid = page.locator('.directory-grid');
    const image = page.locator('#map');
    const card = page.locator('.photo-card');
    const description = await image.getAttribute('alt');
    const trigger = card.getByRole('button', { name: new RegExp(description) });
    const original = await main.innerHTML();
    const mapSize = await image.boundingBox();

    await expectMode(popup, id, 'compact', 'compact');
    assert.equal(await nav.isVisible(), false);
    await page.getByRole('button', { name: '站点工具', exact: true }).click();
    assert.equal(await nav.isVisible(), true);
    assert.equal(await grid.evaluate(n => getComputedStyle(n).gridTemplateColumns), '150px 150px 150px 150px');
    assert.equal(await trigger.innerText(), '展开图片');
    assert.ok((await trigger.getAttribute('title')).includes(description));
    assert.ok((await card.locator('.thumb').boundingBox()).height < 60);
    await trigger.click();
    assert.equal((await image.boundingBox()).height, mapSize.height);
    await trigger.press('Escape');
    assert.equal(await image.isVisible(), false);
    await card.evaluate(n => n.setAttribute('aria-hidden', 'true'));
    await page.locator('#map[data-workveil-attachment="quiet"]').waitFor({ state: 'attached' });
    assert.ok((await card.locator('.thumb').boundingBox()).height < 10, 'Inactive slides should not reserve the image height');
    await card.evaluate(n => n.removeAttribute('aria-hidden'));
    await trigger.waitFor();
    assert.equal(await trigger.count(), 1);

    await page.setViewportSize({ width: 390, height: 780 });
    const toggle = page.locator('[data-workveil-rail-toggle]');
    await toggle.waitFor();
    assert.equal(await nav.isVisible(), false);
    assert.equal((await main.boundingBox()).width, 390);
    assert.equal(await grid.evaluate(n => getComputedStyle(n).gridTemplateColumns.split(' ').length), 2);
    const single = page.locator('.single-column');
    assert.equal(await single.evaluate(n => getComputedStyle(n).gridTemplateColumns.split(' ').length), 1);
    assert.ok(await table.evaluate(n => { n.scrollLeft = 80; return n.scrollLeft > 0; }));
    assert.equal(await table.getByRole('cell').count(), 4);
    const cellButton = table.getByRole('button', { name: /展开图片/ }).first();
    assert.ok((await cellButton.boundingBox()).height < 35);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await toggle.click();
    assert.equal(await nav.isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await nav.isVisible(), false);
    assert.ok(await toggle.evaluate(n => document.activeElement === n));

    await page.setViewportSize({ width: 1100, height: 780 });
    await toggle.waitFor({ state: 'detached' });
    assert.equal(await nav.isVisible(), true);
    await expectMode(popup, id, 'light', 'light');
    assert.ok((await trigger.innerText()).includes(description));
    await expectMode(popup, id, 'toggle', 'original');
    assert.equal(await main.innerHTML(), original);
  } finally {
    await disposeBrowserFixture(context, server, scratch);
  }
});

test('the document workspace navigates live sections and returns native nodes and controls intact', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'workveil-workspace-'));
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
    // Keep the embedded-player test local and deterministic.
    await page.route('https://www.youtube-nocookie.com/embed/sample', route => route.fulfill({ body: 'player fixture' }));
    await page.evaluate(() => {
      const nav = document.createElement('nav');
      nav.id = 'source-tools';
      nav.innerHTML = '<form><label>资料检索 <input></label></form>';
      document.body.prepend(nav);
      const box = document.createElement('div');
      box.className = 'video-frame';
      box.innerHTML = '<iframe title="记录录像" src="https://www.youtube-nocookie.com/embed/sample"></iframe>';
      document.querySelector('main').append(box);
    });
    const iframe = page.locator('iframe');
    const frame = await iframe.elementHandle();
    const original = await page.locator('body').innerHTML();
    await expectMode(popup, id, 'compact', 'compact');
    const workspace = page.locator('[data-workveil-workspace]');
    assert.equal(await workspace.count(), 1);
    assert.equal(await page.evaluate(() => scrollY), 0);
    assert.equal(await page.locator('#source-tools').isVisible(), false);
    assert.equal(await iframe.isVisible(), false);
    const video = page.getByRole('button', { name: '查看视频附件' });
    await video.click();
    assert.equal(await iframe.isVisible(), true);
    await expectMode(popup, id, 'collapse', 'compact');
    assert.equal(await iframe.isVisible(), false);
    assert.equal(await frame.evaluate(el => el === document.querySelector('iframe')), true);

    await page.evaluate(() => {
      const node = document.createElement('section');
      node.style.minHeight = '1200px';
      node.innerHTML = '<article class="status-publish"><div style="background:#111;color:white"><h2>校核记录</h2><p>第三次校核。</p></div></article>';
      document.querySelector('main').append(node);
    });
    await workspace.getByRole('button', { name: '校核记录' }).click();
    const checkedHeading = page.getByRole('heading', { name: '校核记录' });
    assert.equal(await checkedHeading.evaluate(h => getComputedStyle(h.parentElement).backgroundColor), 'rgb(255, 255, 255)');
    const y = (await checkedHeading.boundingBox()).y;
    assert.ok(y >= 52 && y < 85, 'The fixed toolbar should leave the target heading visible');
    await page.setViewportSize({ width: 390, height: 780 });
    const menu = workspace.getByRole('button', { name: '页面目录' });
    await menu.click();
    assert.equal(await menu.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await menu.getAttribute('aria-expanded'), 'false');
    await workspace.getByRole('button', { name: '站点工具' }).click();
    await page.getByLabel('资料检索').fill('参数');
    await workspace.getByRole('button', { name: '回到资料页' }).click();
    assert.equal(await page.locator('#source-tools').isVisible(), false);
    const capture = await popup.evaluate(tabId => chrome.tabs.sendMessage(tabId, { type:'workveil:page', action:'capture' }), id);
    assert.ok(capture.snapshot?.blocks.some(b => b.text?.includes('第三次校核')));
    assert.equal(JSON.stringify(capture.snapshot.blocks).includes('资料工作台'), false);
    await workspace.getByRole('button', { name: '返回原网页' }).click();
    await workspace.waitFor({ state:'detached' });
    assert.equal(await page.getByLabel('资料检索').inputValue(), '参数');
    assert.equal(await page.locator('[data-workveil-frame],[data-workveil-video],[data-workveil-workspace-view]').count(), 0);
    assert.equal(await frame.evaluate(el => el === document.querySelector('iframe')), true);
    await page.locator('main > section').last().evaluate(el => el.remove());
    assert.equal(await page.locator('body').innerHTML(), original);
  } finally {
    await disposeBrowserFixture(context, server, scratch);
  }
});

test('image-only collections keep native originals, respond to live edits and release their UI on exit', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'workveil-image-groups-'));
  let context;
  let server;
  try {
    const fixture = await startFixtureServer(['attachments.html']);
    server = fixture.server;
    const app = await launchWorkveil(join(scratch, 'profile'));
    context = app.context;
    const popup = await context.newPage();
    await popup.goto(app.popupUrl);
    const { page, id } = await openFixture(context, popup, app.extensionId, fixture.origin + '/attachments.html');
    const photos = page.locator('#photos');
    const anchors = await photos.locator('a').elementHandles();
    const original = await page.locator('main').innerHTML();
    const group = photos.locator('[data-workveil-group-tools] button');
    const mode = command => expectMode(popup, id, command, command);
    await mode('compact');

    assert.equal(await group.innerText(), '图片附件（3）');
    assert.equal(await group.getAttribute('aria-expanded'), 'false');
    assert.equal(await photos.getByRole('link').count(), 0);
    assert.deepEqual(await page.locator('[data-workveil-image-group]').evaluateAll(nodes => nodes.map(n => n.id).sort()), ['photos', 'unlinked']);
    await group.focus();
    await group.press('Enter');
    assert.equal(await photos.getByRole('link', { name: '原图' }).count(), 3);
    const first = photos.locator('[data-workveil-group-index="1"]');
    const second = photos.locator('[data-workveil-group-index="2"]');
    assert.equal(await first.innerText(), '水泵接口');
    const rows = await photos.evaluate(el => [...el.querySelectorAll('a')].map((link, i) => {
      const b = el.querySelector('[data-workveil-group-index="' + (i + 1) + '"]').getBoundingClientRect();
      const a = link.getBoundingClientRect();
      return a.top < b.bottom && a.bottom > b.top;
    }));
    assert.deepEqual(rows, [true, true, true]);
    await first.click();
    assert.equal(await photos.locator('img').first().isVisible(), true);
    await second.click();
    assert.equal(await photos.locator('img').first().isVisible(), false);
    assert.equal(await photos.locator('img').nth(1).isVisible(), true);
    await second.press('Escape');
    assert.equal(await group.getAttribute('aria-expanded'), 'true');
    assert.equal(await photos.locator('img').nth(1).isVisible(), false);
    await photos.getByRole('link', { name: '原图' }).nth(1).click();
    assert.equal(await page.evaluate(() => openedSource), '/photo-2.png');
    const nativeViewer = page.locator('#lightbox_container[data-workveil-frame="viewer"]');
    await nativeViewer.waitFor();
    assert.ok(await nativeViewer.getByRole('img', { name: '现场原图' }).isVisible());
    assert.equal(await nativeViewer.locator('[data-workveil-attachment]').count(), 0);
    assert.ok(await nativeViewer.evaluate(el => el.contains(document.elementFromPoint(4, 4))));
    assert.ok(await page.locator('#lightbox_shroud[data-workveil-frame="viewer-backdrop"]').isVisible());
    await nativeViewer.getByRole('button', { name: '下一张' }).click();
    assert.equal(await page.evaluate(() => openedSource), '/photo-3.png');
    await nativeViewer.getByRole('button', { name: '关闭原图' }).click();
    await nativeViewer.waitFor({ state: 'hidden' });
    assert.equal(await group.getAttribute('aria-expanded'), 'true');
    await second.focus();
    await second.press('Escape');
    assert.equal(await group.getAttribute('aria-expanded'), 'false');
    assert.ok(await group.evaluate(b => b === document.activeElement));

    const desktop = page.viewportSize();
    await group.click();
    await page.setViewportSize({ width: 480, height: 700 });
    await photos.waitFor({ state: 'hidden' });
    await page.setViewportSize(desktop);
    await group.waitFor();
    assert.equal(await group.getAttribute('aria-expanded'), 'false');

    // A lazy image arriving inside a closed group must still receive its preview.
    await photos.evaluate(el => {
      const link = photo(4);
      const img = link.firstElementChild;
      img.dataset.src = img.src;
      img.removeAttribute('src');
      el.append(link);
    });
    await waitFor(async () => (await group.innerText()) === '图片附件（4）', 'The count should follow new source images');
    await group.click();
    const added = photos.locator('img').last();
    assert.equal(await added.getAttribute('src'), null);
    await photos.locator('[data-workveil-group-index="4"]').click();
    assert.equal(await added.getAttribute('src'), await added.getAttribute('data-src'));
    await expectMode(popup, id, 'collapse', 'compact');
    assert.equal(await group.getAttribute('aria-expanded'), 'false');
    assert.equal(await added.isVisible(), false);
    await photos.locator('a').last().evaluate(n => n.remove());
    await waitFor(async () => (await group.innerText()) === '图片附件（3）', 'The count should follow removed images');

    // New site controls take precedence over an existing disclosure.
    await photos.evaluate(n => n.append(document.createElement('input')));
    await group.waitFor({ state: 'detached' });
    assert.equal(await photos.locator('input').isVisible(), true);
    await photos.locator('input').evaluate(n => n.remove());
    await group.waitFor();
    const capture = await popup.evaluate(tabId => chrome.tabs.sendMessage(tabId, { type:'workveil:page', action:'capture' }), id);
    assert.ok(capture.snapshot.blocks.some(b => b.kind === 'attachment' && b.text.includes('水泵接口')));
    assert.ok(!JSON.stringify(capture.snapshot.blocks).includes('图片附件（3）'));

    await page.getByRole('button', { name:'站点工具', exact:true }).click();
    assert.equal(await group.count(), 0);
    await page.getByRole('button', { name:'回到资料页', exact:true }).click();
    await group.waitFor();
    await mode('light');
    assert.equal(await page.locator('[data-workveil-group-tools], [data-workveil-group-index]').count(), 0);
    await mode('compact');
    await group.waitFor();
    await page.getByRole('button', { name:'返回原网页', exact:true }).click();
    assert.equal(await page.locator('main').innerHTML(), original);
    for (const [i, anchor] of anchors.entries()) assert.ok(await anchor.evaluate((a, index) => a === document.querySelectorAll('#photos a')[index], i));
  } finally {
    await disposeBrowserFixture(context, server, scratch);
  }
});

test('narrow discussion pages keep their return links inside the column and at the top of the document', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'workveil-discussion-width-'));
  let context;
  let server;
  try {
    const fixture = await startFixtureServer(['forum.html']);
    server = fixture.server;
    const app = await launchWorkveil(join(scratch, 'profile'));
    context = app.context;
    const popup = await context.newPage();
    await popup.goto(app.popupUrl);
    const { page, id } = await openFixture(context, popup, app.extensionId, fixture.origin + '/forum.html');
    await page.evaluate(() => {
      const top = document.createElement('header');
      top.id = 'top';
      top.innerHTML = '<span id="search-tools">站内检索</span>';
      document.body.prepend(top);
      const post = document.querySelector('[data-forum-post]');
      post.classList.add('post');
      post.style.cssText = 'margin-inline:-5px;min-height:1000px';
      const footer = document.createElement('div');
      footer.className = 'back2top';
      footer.style.paddingTop = '850px';
      footer.innerHTML = '<a href="#top" style="float:right;margin-right:-10px">回到顶部</a>';
      post.append(footer);
    });
    await expectMode(popup, id, 'compact', 'compact');
    const back = page.getByRole('link', { name:'回到顶部' });
    for (const width of [320, 390, 414]) {
      await page.setViewportSize({ width, height:780 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.ok(await back.evaluate(link => link.getBoundingClientRect().right <= link.closest('main').getBoundingClientRect().right + .1));
    }
    for (let i = 0; i < 2; i++) {
      await back.click();
      await waitFor(() => page.evaluate(() => scrollY === 0 && location.hash === '#top'), 'The return link should lead back to the document title');
      assert.equal(await page.locator('html').getAttribute('data-workveil-workspace-view'), 'document');
    }
    await page.evaluate(() => { location.hash = 'search-tools'; });
    await page.locator('html[data-workveil-workspace-view="full"]').waitFor();
    assert.equal(await page.locator('#search-tools').isVisible(), true);
    await expectMode(popup, id, 'toggle', 'original');
    assert.equal(await back.evaluate(link => getComputedStyle(link).marginRight), '-10px');
  } finally {
    await disposeBrowserFixture(context, server, scratch);
  }
});
