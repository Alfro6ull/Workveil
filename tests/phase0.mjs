import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  action, activeTabId, captureArtifact, disposeBrowserFixture, expectMode, exportedMarkdown, grantActiveTab, launchWorkveil, openFixture,
  saveReaderSnapshot, siteRequest, startFixtureServer, waitFor,
} from './browser-harness.mjs';
import { verifyStudio } from './studio-regression.mjs';

async function expectReadingState(popup, tabId, command, mode, covered, mutedByWorkveil) {
  const response = await expectMode(popup, tabId, command, mode);
  assert.equal(response.covered, covered);
  assert.equal(response.mutedByWorkveil, mutedByWorkveil);
}

function mutedInfo(extensionPage, tabId) {
  return extensionPage.evaluate(async (id) => (await chrome.tabs.get(id)).mutedInfo, tabId);
}

function chapterPosition(page) {
  return page.locator('#chapter-two').evaluate((chapter) => chapter.getBoundingClientRect().top);
}

async function verifyGuide(context, popup, extensionId, guideUrl, externalExtensionId, t) {
  const guide = await context.newPage();
  await guide.goto(guideUrl);
  await grantActiveTab(context, guide, extensionId);
  const guideId = await activeTabId(popup, guide);
  const map = guide.locator('#map-image');
  const note = guide.locator('#guide-note');
  const route = guide.locator('#route-select');
  const chapterLink = guide.locator('#guide-toc a[href="#chapter-two"]');
  const attachment = guide.getByRole('button', { name: /地下水道路线/ });
  const color = guide.locator('#chapter-two figure').getByRole('button', { name: '灰度' });
  const mapStyle = await map.getAttribute('style');
  const background = guide.locator('#decorative-background');
  const backgroundStyle = await background.getAttribute('style');
  const cssBackground = guide.locator('#css-background-banner');
  const cssBackgroundValue = await cssBackground.evaluate(node => getComputedStyle(node).backgroundImage);
  const carouselBackground = guide.locator('.carousel-shell');
  const carouselBackgroundValue = await carouselBackground.evaluate(node => getComputedStyle(node).backgroundImage);
  const swiperSlide = guide.locator('.swiper-slide');
  const swiperPseudoBackground = () => swiperSlide.evaluate(node => getComputedStyle(node, '::before').backgroundImage);
  const swiperPseudoBackgroundValue = await swiperPseudoBackground();
  const lateBackground = guide.locator('#late-background');
  const lateImage = guide.locator('#late-image');
  const siteHeader = guide.locator('#site-header');
  const siteHeaderBackground = await siteHeader.evaluate(node => getComputedStyle(node).backgroundImage);
  const metadataBackground = guide.locator('#metadata-background');
  const metadataBackgroundValue = await metadataBackground.evaluate(node => getComputedStyle(node).backgroundImage);
  const hiddenImage = guide.locator('#hidden-image');
  const hiddenStyle = await hiddenImage.getAttribute('style');
  const mapFilter = () => map.evaluate((image) => getComputedStyle(image).filter);

  await t.test('light mode protects guide controls and cleans up dynamic replies', async () => {
    await note.fill('保留地下水道笔记');
    await route.selectOption('west');
    await expectMode(popup, guideId, 'light', 'light');
    for (const selector of ['#ad-banner', '#floating-promo', '#decorative-emoji', '#hidden-image', '#gif-image']) {
      assert.equal(await guide.locator(selector).isVisible(), false, selector);
    }
    for (const selector of ['#guide-toc', '#image-link', '#image-button', '#route-table', '#status-emoji', '#guide-note', '#route-select']) {
      assert.equal(await guide.locator(selector).isVisible(), true, selector);
    }
    assert.equal(await guide.locator('#image-link [data-workveil-image-label]').innerText(), '前往地下水道');
    assert.equal(await guide.locator('#image-link [data-workveil-image-label]').isVisible(), true);
    assert.equal(await guide.locator('#image-button [data-workveil-image-label]').innerText(), '标记营地');
    assert.equal(await guide.locator('#image-button [data-workveil-image-label]').isVisible(), true);
    const oversizedShell = guide.locator('#oversized-image-shell');
    assert.equal(await guide.locator('#oversized-image').isVisible(), false, 'Large decorative image should be folded');
    assert.equal(await guide.locator('#oversized-image').evaluate(image => getComputedStyle(image).display), 'none', 'Folding must override the site’s important inline display');
    assert.equal(await guide.locator('#oversized-image').evaluate(image => image.style.getPropertyPriority('display')), 'important', 'The site’s style should survive folding');
    assert.ok(await oversizedShell.evaluate(node => node.getBoundingClientRect().height < 60), 'Empty media shell should collapse to a compact attachment row instead of leaving a large blank block');
    assert.equal(await oversizedShell.evaluate(node => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)', 'Placeholder shell should not retain a loud background color');
    assert.equal(await guide.getByRole('link', { name: '前往地下水道' }).isVisible(), true);
    assert.equal(await guide.getByRole('button', { name: '标记营地', exact: true }).isVisible(), true);
    assert.match(await guide.locator('#route-table').innerText(), /90 级\s+12 秒/);
    assert.equal(await guide.locator('#decorative-title [data-workveil-decorative-emoji]').count(), 2, 'Leading and trailing decorative emoji should be isolated');
    assert.equal(await guide.locator('#decorative-title [data-workveil-decorative-emoji]').first().isVisible(), false);
    assert.equal(await guide.locator('.badge').evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(233, 238, 232)', 'Decorative badges should use a neutral surface');
    assert.equal(await guide.locator('.tag').evaluate(node => getComputedStyle(node).boxShadow), 'none', 'Decorative tags should lose decorative shadows');
    assert.match(await guide.locator('pre code').innerText(), /--checkpoint=✅/);
    assert.equal(await background.evaluate((node) => getComputedStyle(node).backgroundImage), 'none');
    assert.equal(await siteHeader.evaluate(node => getComputedStyle(node).backgroundImage), siteHeaderBackground, 'A header containing navigation must retain its background');
    assert.equal(await cssBackground.evaluate(node => getComputedStyle(node).backgroundImage), 'none', 'Inline-ID CSS background artwork should be folded');
    assert.equal(await carouselBackground.evaluate(node => getComputedStyle(node).backgroundImage), 'none', 'Class-identified carousel artwork should be folded');
    assert.equal(await swiperPseudoBackground(), 'none', 'Common slider pseudo-element artwork should be folded');
    assert.equal(await metadataBackground.evaluate(node => getComputedStyle(node).backgroundImage), 'none', 'Lazy background metadata should be recognized');
    await guide.locator('#late-background').evaluate(node => { node.style.backgroundImage = 'url("https://example.invalid/late-carousel.jpg")'; });
    await waitFor(async () => lateBackground.evaluate(node => getComputedStyle(node).backgroundImage === 'none'), 'A background added after activation should be folded');
    const lateImageLoader = guide.locator('#load-late-image');
    await lateImageLoader.scrollIntoViewIfNeeded();
    const loaderHitTest = await lateImageLoader.evaluate(button => {
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        target: hit?.tagName ?? null,
        id: hit?.id ?? null,
        className: typeof hit?.className === 'string' ? hit.className : '',
        pointerEvents: hit ? getComputedStyle(hit).pointerEvents : null,
        buttonReceivesHit: Boolean(hit && (hit === button || button.contains(hit))),
      };
    });
    assert.equal(loaderHitTest.buttonReceivesHit, true, `Late-image loader is blocked by ${JSON.stringify(loaderHitTest)}`);
    await lateImageLoader.click({ timeout: 5_000 });
    const lateImageTrigger = guide.locator('#late-image-host').getByRole('button', { name: /延迟设置来源的示意图/ });
    await waitFor(() => lateImageTrigger.isVisible(), 'An image whose lazy source is set after insertion should get an attachment control');
    assert.equal(await lateImage.isVisible(), false, 'Dynamically loaded image should be folded');
    assert.equal(await lateImage.getAttribute('src'), null, 'Deferred image source should not be requested while folded');
    await lateImageTrigger.click();
    await waitFor(async () => Boolean(await lateImage.getAttribute('src')), 'Opening an attachment should promote its deferred image source');
    assert.equal(await lateImage.getAttribute('src'), await lateImage.getAttribute('data-lazy-src'));
    await lateImageTrigger.click();
    assert.equal(await lateImage.getAttribute('data-workveil-attachment'), 'closed');
    const hero = guide.locator('.hero-banner');
    assert.equal(await hero.evaluate(node => getComputedStyle(node, '::before').backgroundImage), 'none');
    assert.equal(await hero.innerText(), '北线入口');
    assert.equal(await background.getAttribute('style'), backgroundStyle);
    assert.equal(await siteHeader.evaluate(node => getComputedStyle(node).backgroundImage), siteHeaderBackground, 'Navigation header background should remain unchanged');
    assert.equal(await note.inputValue(), '保留地下水道笔记');
    assert.equal(await route.inputValue(), 'west');
    assert.equal(await guide.locator('figure').filter({ has: guide.locator('#unlabelled-image') })
      .getByRole('button', { name: /暂无文字说明/ }).count(), 1);
    await guide.locator('#add-reply').click();
    await waitFor(() => guide.getByRole('button', { name: /西线阀门照片/ }).isVisible(), 'Reply attachment should be processed');
    assert.match(await guide.locator('#dynamic-reply').innerText(), /西线阀门仍可使用。\s*✅/);
    assert.equal(await guide.locator('#dynamic-avatar').isVisible(), false);
    assert.equal(await guide.locator('#dynamic-image').isVisible(), false);
    await guide.locator('#image-button').click();
    assert.equal(await guide.locator('#image-button-result').innerText(), '标记次数：1');
    await guide.locator('#image-link').click();
    assert.equal(new URL(guide.url()).hash, '#chapter-two');
  });

  await t.test('MediaWiki table links and gallery images fold without breaking their source controls', async () => {
    const tableImage = guide.locator('#wiki-table-image');
    const galleryImage = guide.locator('#gallery-gif');
    const buttonImage = guide.locator('#button-image');
    const table = guide.locator('#mediawiki-image-table');
    const tablePreview = table.locator('[data-workveil-attachment-trigger]');
    const galleryPreview = guide.locator('#mediawiki-gallery [data-workveil-attachment-trigger]');
    const buttonPreview = guide.locator('#image-button').locator('xpath=preceding-sibling::*[1]').locator('[data-workveil-attachment-trigger]');

    assert.equal(await table.isVisible(), true);
    assert.match(await table.innerText(), /入口压力 12 千帕；每分钟流量 200 升/);
    assert.equal(await tableImage.getAttribute('data-workveil-attachment'), 'closed');
    assert.equal(await galleryImage.getAttribute('data-workveil-attachment'), 'closed');
    assert.equal(await buttonImage.getAttribute('data-workveil-attachment'), 'closed');
    assert.equal(await tableImage.isVisible(), false);
    assert.equal(await galleryImage.isVisible(), false);
    assert.equal(await buttonImage.isVisible(), false);
    assert.equal(await guide.getByRole('link', { name: '水泵构造图' }).isVisible(), true);
    const sourceLink = guide.locator('#mediawiki-gallery').getByRole('link', { name: /原图/ });
    assert.equal(await sourceLink.isVisible(), true);
    assert.equal(await tablePreview.isVisible(), true);
    assert.equal(await galleryPreview.isVisible(), true);
    assert.equal(await galleryPreview.innerText(), '展开图片');
    assert.equal(await buttonPreview.isVisible(), true);

    const beforePreview = guide.url();
    await buttonPreview.click();
    assert.equal(await buttonImage.getAttribute('data-workveil-attachment'), 'open');
    assert.equal(await buttonImage.isVisible(), true);
    assert.equal(guide.url(), beforePreview, 'Opening the button image preview must stay on the page');
    await buttonPreview.click();
    assert.equal(await buttonImage.getAttribute('data-workveil-attachment'), 'closed');
    assert.equal(await buttonImage.isVisible(), false);

    await tablePreview.click();
    assert.equal(await tableImage.getAttribute('data-workveil-attachment'), 'open');
    assert.equal(await tableImage.isVisible(), true);
    assert.equal(guide.url(), beforePreview, 'Opening an attachment must not follow its source link');
    await tablePreview.click();
    assert.equal(await tableImage.getAttribute('data-workveil-attachment'), 'closed');
    assert.equal(await tableImage.isVisible(), false);

    await galleryPreview.click();
    assert.equal(await galleryImage.getAttribute('data-workveil-attachment'), 'open');
    assert.equal(await galleryImage.isVisible(), true);
    assert.equal(guide.url(), beforePreview, 'Opening a gallery preview must stay on the page');
    await galleryPreview.click();
    assert.equal(await galleryImage.getAttribute('data-workveil-attachment'), 'closed');
    assert.equal(await galleryImage.isVisible(), false);
    assert.match(await table.innerText(), /入口压力 12 千帕；每分钟流量 200 升/);

    await guide.getByRole('link', { name: '水泵构造图' }).click();
    assert.equal(new URL(guide.url()).hash, '#wiki-image-source');
    await sourceLink.click();
    assert.equal(new URL(guide.url()).hash, '#gallery-image-source');
  });

  await t.test('lazy-loaded pictures fold and restore without changing their DOM image', async () => {
    await guide.locator('#load-lazy-gallery').click();
    const image = guide.locator('#lazy-image');
    const preview = guide.locator('#lazy-figure [data-workveil-attachment-trigger]');
    await waitFor(async () => (await image.getAttribute('data-workveil-attachment')) === 'closed', 'Lazy image should be folded after insertion');
    assert.equal(await preview.isVisible(), true);
    assert.equal(await image.isVisible(), false);
    const beforePreview = guide.url();
    await preview.click();
    assert.equal(await image.getAttribute('data-workveil-attachment'), 'open');
    assert.equal(await image.isVisible(), true);
    assert.equal(guide.url(), beforePreview);
    await preview.click();
    assert.equal(await image.getAttribute('data-workveil-attachment'), 'closed');
    assert.equal(await image.isVisible(), false);
  });

  await t.test('a live update keeps its status icon and reveals the original clickable map on request', async () => {
    const map = guide.locator('#hotspot-map');
    const trigger = guide.locator('#route-updates').getByRole('button', {name: /分区地图/});
    assert(await guide.locator('#route-status-icon').isVisible());
    assert(!await map.isVisible());
    await trigger.click();
    assert(await map.isVisible());
    await map.scrollIntoViewIfNeeded();
    const bounds = await map.boundingBox();
    await guide.mouse.click(bounds.x + 24, bounds.y + 24);
    await waitFor(() => new URL(guide.url()).hash === '#chapter-two', 'The map area should keep its native link');
    await trigger.press('Escape');
    assert(!await map.isVisible());
  });

  await t.test('maps open with the keyboard and restore focus when collapsed', async () => {
    assert.equal(await map.isVisible(), false);
    assert.equal(await attachment.getAttribute('aria-expanded'), 'false');
    await attachment.hover();
    assert.equal(await map.isVisible(), false);
    await attachment.press('Enter');
    assert.equal(await map.isVisible(), true);
    assert.equal(await attachment.getAttribute('aria-expanded'), 'true');
    assert.equal(await mapFilter(), 'none');
    await color.press('Space');
    assert.equal(await color.getAttribute('aria-pressed'), 'true');
    assert.match(await mapFilter(), /grayscale\(1\)/);
    await color.press('Space');
    assert.equal(await mapFilter(), 'none');
    await color.press('Escape');
    assert.equal(await map.isVisible(), false);
    assert.ok(await attachment.evaluate((button) => button === document.activeElement));
    await attachment.press('Enter');
    await expectReadingState(popup, guideId, 'collapse', 'light', false, false);
    assert.equal(await map.isVisible(), false);
    assert.equal(await map.getAttribute('style'), mapStyle);
    assert.ok(await map.evaluate((image) => image === window.fixture.mapImage));
  });

  await t.test('cover restores the chapter with the map folded and media quiet', async () => {
    const video = guide.locator('#guide-video');
    const paused = () => video.evaluate((element) => element.paused);
    await guide.locator('#play-media').click();
    await waitFor(async () => !(await paused()), 'Fixture video should be playing before cover');
    await attachment.press('Enter');
    await chapterLink.click();
    const originalPosition = await chapterPosition(guide);
    assert.equal(await map.isVisible(), true);
    assert.equal((await mutedInfo(popup, guideId)).muted, false);

    await expectReadingState(popup, guideId, 'cover', 'light', true, true);
    const cover = guide.getByRole('dialog', { name: '阅读已暂停' });
    assert.equal(await cover.isVisible(), true);
    assert.ok(await cover.evaluate((dialog) => [
      [1, 1],
      [innerWidth / 2, innerHeight / 2],
      [innerWidth - 1, innerHeight - 1],
    ].every(([x, y]) => dialog.contains(document.elementFromPoint(x, y)))), 'Cover should intercept the viewport');
    assert.ok(await chapterLink.evaluate((link) => {
      link.focus();
      return document.activeElement !== link;
    }), 'Page controls should be inert under the cover');
    assert.equal(await paused(), true);
    const workveilMute = await mutedInfo(popup, guideId);
    assert.equal(workveilMute.muted, true);
    assert.equal(workveilMute.extensionId, extensionId);
    await popup.reload();
    const coverButton = popup.locator('#toggle-cover');
    const soundButton = popup.locator('#resume-sound');
    await waitFor(() => coverButton.isEnabled(), 'Popup should allow the reader to dismiss the cover');
    assert.match(await coverButton.innerText(), /继续阅读/);
    assert.equal(await soundButton.isVisible(), false);
    await coverButton.evaluate((button) => button.click());
    await waitFor(() => soundButton.isVisible(), 'Popup should offer to restore sound after dismissing the cover');
    await expectReadingState(popup, guideId, 'status', 'light', false, true);
    assert.equal(await cover.count(), 0);
    assert.equal(await guide.locator('#route-table').isVisible(), true);
    assert.equal(await map.isVisible(), false);
    assert.equal(await paused(), true);
    assert.equal((await mutedInfo(popup, guideId)).muted, true);
    assert.equal(new URL(guide.url()).hash, '#chapter-two');
    assert.ok(Math.abs((await chapterPosition(guide)) - originalPosition) <= 1, 'Cover should restore the reading position');
    await soundButton.evaluate((button) => button.click());
    await waitFor(async () => !(await soundButton.isVisible()), 'Popup should hide the sound action after unmuting');
    await expectReadingState(popup, guideId, 'status', 'light', false, false);
    assert.equal((await mutedInfo(popup, guideId)).muted, false);
    assert.equal(await paused(), true);
  });

  await t.test('original restores page content and keeps an independently muted tab muted', async () => {
    await expectReadingState(popup, guideId, 'toggle', 'original', false, false);
    assert.equal(await cssBackground.evaluate(node => getComputedStyle(node).backgroundImage), cssBackgroundValue, 'Original CSS background should be restored after leaving light mode');
    assert.equal(await carouselBackground.evaluate(node => getComputedStyle(node).backgroundImage), carouselBackgroundValue, 'Original carousel background should be restored after leaving light mode');
    assert.equal(await swiperPseudoBackground(), swiperPseudoBackgroundValue, 'Original pseudo-element artwork should be restored after leaving light mode');
    assert.match(await lateBackground.evaluate(node => getComputedStyle(node).backgroundImage), /late-carousel/);
    assert.equal(await metadataBackground.evaluate(node => getComputedStyle(node).backgroundImage), metadataBackgroundValue, 'Lazy metadata background should restore after exiting light mode');
    assert.equal(await lateImage.isVisible(), true, 'Dynamically loaded image element should restore with the original page');
    assert.equal(await lateImage.getAttribute('src'), null, 'Workveil-promoted source should be removed when restoring the original page');
    for (const selector of ['#ad-banner', '#floating-promo', '#decorative-emoji', '#dynamic-avatar', '#dynamic-image', '#map-image', '#linked-image', '#button-image', '#wiki-table-image', '#gallery-gif', '#lazy-image']) {
      assert.equal(await guide.locator(selector).isVisible(), true, selector);
    }
    assert.equal(await attachment.count(), 0);
    assert.equal(await hiddenImage.isVisible(), false);
    assert.equal(await hiddenImage.getAttribute('style'), hiddenStyle);
    assert.equal(await guide.locator('#oversized-image').getAttribute('hidden'), null, 'Leaving light mode must restore the image hidden state');
    assert.equal(await guide.locator('#oversized-image').evaluate(image => image.style.getPropertyValue('display')), 'inline-block', 'Leaving light mode must restore the original inline display');
    assert.equal(await guide.locator('#oversized-image').evaluate(image => image.style.getPropertyPriority('display')), 'important', 'Leaving light mode must restore the original inline display priority');
    assert.equal(await map.getAttribute('style'), mapStyle);
    assert.ok(await guide.locator('#linked-image').evaluate((image) => image === window.fixture.linkedImage));
    assert.ok(await guide.locator('#button-image').evaluate((image) => image === window.fixture.buttonImage));
    assert.ok(await guide.locator('#wiki-table-image').evaluate((image) => image === window.fixture.wikiTableImage));
    assert.ok(await guide.locator('#gallery-gif').evaluate((image) => image === window.fixture.galleryGif));
    assert.ok(await guide.locator('#lazy-image').evaluate((image) => image === window.fixture.lazyImage));
    assert.equal(await background.getAttribute('style'), backgroundStyle);
    assert.match(await background.evaluate((node) => getComputedStyle(node).backgroundImage), /^linear-gradient/);
    assert.match(await guide.locator('.hero-banner').evaluate(node => getComputedStyle(node, '::before').backgroundImage), /^url\(/);
    assert.equal(await note.inputValue(), '保留地下水道笔记');
    assert.equal(await route.inputValue(), 'west');
    await guide.locator('#image-button').click();
    assert.equal(await guide.locator('#image-button-result').innerText(), '标记次数：2');

    const muteOwner = await context.newPage();
    await muteOwner.goto(`chrome-extension://${externalExtensionId}/mute.html`);
    await muteOwner.evaluate((id) => chrome.tabs.update(id, { muted: true }), guideId);
    await guide.bringToFront();
    const externalMute = await mutedInfo(popup, guideId);
    assert.equal(externalMute.muted, true);
    assert.equal(externalMute.extensionId, externalExtensionId);
    await expectReadingState(popup, guideId, 'cover', 'original', true, false);
    await expectReadingState(popup, guideId, 'cover', 'original', false, false);
    // The command may reject when the tab is muted by another party.
    await action(popup, guideId, 'unmute');
    assert.deepEqual(await mutedInfo(popup, guideId), externalMute);
    assert.equal(await map.isVisible(), true);
  });
}

async function verifyDeepReading(context, popup, extensionId, origin, t) {
  const openSource = (name) => openFixture(context, popup, extensionId, `${origin}/${name}.html`);

  await t.test('discussion refreshes on request and remains available after the source tab closes', async () => {
    const { page, id, reader } = await openSource('forum');
    await expectMode(popup, id, 'deep', 'deep');
    const readingArea = reader.locator('[data-reader-scroll]');
    await readingArea.waitFor();
    assert.equal(await reader.evaluate((dialog) => dialog.matches(':modal')), true);
    const seventh = reader.locator('[data-block-kind="reply"]').filter({ hasText: '第 7 楼' });
    assert.match(await seventh.innerText(), /白鹭/);
    assert.match(await seventh.innerText(), /回复 第 2 楼/);
    assert.match(await seventh.innerText(), /2026-12-02T11:20:00\+08:00/);
    assert.equal(await reader.locator('[data-block-kind="quote"] a').getAttribute('href'), `${origin}/forum.html#post-2`);
    assert.doesNotMatch(await readingArea.innerText(), /广告样本/);
    const refresh = reader.locator('[data-reader-refresh]');
    assert.equal(await refresh.isVisible(), false);

    // Simulate an asynchronously appended reply while the source UI is inert.
    await page.locator('#load-reply').evaluate((button) => button.click());
    await refresh.waitFor();
    assert.doesNotMatch(await readingArea.innerText(), /已用北线撤离/);
    await refresh.click();
    const eighth = reader.locator('[data-block-kind="reply"]').filter({ hasText: '已用北线撤离' });
    await eighth.waitFor();
    assert.match(await eighth.innerText(), /风铃/);
    assert.match(await eighth.innerText(), /回复 第 7 楼/);
    await saveReaderSnapshot(reader);
    await page.close();

    const [library] = await Promise.all([
      context.waitForEvent('page'),
      popup.locator('#open-library').evaluate((button) => button.click()),
    ]);
    await library.getByRole('button', { name: /地下水道讨论串/ }).first().click();
    const saved = library.locator('#reader-host');
    await saved.locator('[data-reader-scroll]').waitFor();
    assert.ok((await saved.locator('[data-block-kind="reply"]').allTextContents()).some((text) => text.includes('已用北线撤离')));
    const markdown = await exportedMarkdown(library, saved);
    assert.ok(markdown.includes(`${origin}/forum.html#post-2`));
    assert.match(markdown, /第 7 楼 · 白鹭.*回复 第 2 楼/);
    assert.match(markdown, /已用北线撤离/);
  });

  await t.test('Wiki table retains merged headers, values, units and source in Markdown', async () => {
    const { page, id, reader } = await openSource('wiki');
    await expectMode(popup, id, 'deep', 'deep');
    const table = reader.getByRole('table', { name: '版本 2.4 阀门参数表' });
    await table.waitFor();
    assert.equal(await table.getByRole('columnheader', { name: '等级' }).getAttribute('rowspan'), '2');
    assert.equal(await table.getByRole('columnheader', { name: '阀门参数' }).getAttribute('colspan'), '2');
    assert.match(await table.innerText(), /90 级\s+12 秒\s+9 点/);
    await captureArtifact(page, 'wiki-reader.png');
    const markdown = await exportedMarkdown(page, reader);
    assert.ok(markdown.includes(`${origin}/wiki.html`));
    assert.ok(markdown.includes('| 等级 | 阀门参数 |  |'));
    assert.ok(markdown.includes('|  | 冷却（秒） | 消耗（点） |'));
    assert.ok(markdown.includes('| 90 级 | 12 秒 | 9 点 |'));
    await page.close();
  });

  await t.test('the popup can open light cleanup directly after using deep reading', async () => {
    const {page, id, reader} = await openSource('guide');
    await expectMode(popup, id, 'deep', 'deep');
    const summary = reader.locator('[data-reader-summary]');
    await summary.waitFor();
    assert.match(await summary.innerText(), /内容块 \d+/);
    assert.match(await summary.innerText(), /图片附件 \d+/);
    const lazyAttachment = reader.getByRole('button', { name: /延迟加载路线图/ });
    await lazyAttachment.waitFor();
    const lazyBlock = reader.locator('[data-block-kind="attachment"]').filter({ hasText: '延迟加载路线图' });
    const lazyPreview = lazyBlock.locator('.attachment-preview');
    const lazyPreviewImage = lazyPreview.locator('img');
    assert.equal(await lazyPreviewImage.count(), 1);
    assert.equal(await lazyPreview.isVisible(), false, 'Deep-reader attachments should remain folded by default');
    assert.equal(await lazyPreviewImage.getAttribute('src'), null, 'Deep-reader lazy images should not load before the user opens them');
    await lazyBlock.getByRole('button', { name: /延迟加载路线图/ }).click();
    await waitFor(async () => Boolean(await lazyPreviewImage.getAttribute('src')), 'Opening the deep-reader attachment should load its source');
    assert.ok((await lazyPreviewImage.getAttribute('src'))?.startsWith('data:image/svg+xml,'), 'Deferred SVG source should load when opened');
    const mediaNotice = page.locator('[data-workveil-reader] .media-notice');
    await mediaNotice.waitFor();
    assert.match(await mediaNotice.innerText(), /SVG 图形 1 个/);
    assert.match(await mediaNotice.innerText(), /Canvas 画布 1 个/);
    assert.match(await mediaNotice.innerText(), /嵌入框架 1 个/);
    const brokenBlock = reader.locator('[data-block-kind="attachment"]').filter({ hasText: '损坏图片测试' });
    await brokenBlock.getByRole('button', { name: /损坏图片测试/ }).click();
    const brokenNotice = brokenBlock.getByRole('status');
    await brokenNotice.waitFor();
    assert.equal(await brokenNotice.isVisible(), true, 'A broken image should expose a visible loading failure notice');
    assert.equal(await brokenBlock.getByRole('link', { name: '打开图片链接' }).getAttribute('href'), new URL('#broken-image-source', await page.url()).href);
    await expectMode(popup, id, 'toggle', 'original');
    await popup.reload();
    const light = popup.getByRole('button', {name: '轻度净化', exact: true});
    await waitFor(() => light.isEnabled(), 'The light cleanup button should address the source tab');
    await light.evaluate(button => button.click());
    await page.locator('html[data-workveil-mode="light"]').waitFor();
    assert(!await page.locator('#gallery-gif').isVisible());
    await expectMode(popup, id, 'toggle', 'original');
    await expectMode(popup, id, 'toggle', 'light');
    await page.close();
  });

  await t.test('deep reader can locate an extracted paragraph in the original page', async () => {
    const { page, id, reader } = await openSource('guide');
    await expectMode(popup, id, 'deep', 'deep');
    const sourceBlock = reader.locator('[data-block-kind="text"]').filter({ hasText: '沿蓝色路线到达阀门' }).first();
    await sourceBlock.waitFor();
    await sourceBlock.getByRole('button', { name: '定位原文' }).click();
    await reader.waitFor({ state: 'detached' });
    const originalParagraph = page.locator('#chapter-two-intro');
    await originalParagraph.waitFor();
    const top = await originalParagraph.evaluate(element => element.getBoundingClientRect().top);
    assert.ok(top >= -2 && top < 220, `Located source paragraph should be near the viewport top, got ${top}`);
    await expectMode(popup, id, 'status', 'original');
    await page.close();
  });

  await t.test('homepage-style short-card feeds fall back instead of becoming a fake article', async () => {
    const { page, id, reader } = await openSource('feed');
    const response = await expectMode(popup, id, 'deep', 'compact');
    assert.match(response.notice, /(?:选|正文)/);
    assert.equal(await reader.count(), 0);
    assert.equal(await page.locator('article').count(), 6);
    await page.close();
  });

  await t.test('empty extraction falls back to compact layout and manual selection opens the reader', async () => {
    const { page, id, reader } = await openSource('selection');
    const fallback = await expectMode(popup, id, 'deep', 'compact');
    assert.match(fallback.notice, /(?:选|正文)/);
    assert.equal(await reader.count(), 0);
    const selection = await action(popup, id, 'select');
    assert.equal(selection?.ok, true, JSON.stringify(selection));
    await page.locator('#manual-note').click();
    const readingArea = reader.locator('[data-reader-scroll]');
    await readingArea.waitFor();
    assert.match(await readingArea.innerText(), /手动选中的短注记：到达西线闸门后检查照明/);
    await expectMode(popup, id, 'status', 'deep');
    await page.close();
  });
}

async function verifyRules(context, popup, extensionId, origin) {
  const guideUrl = `${origin}/guide.html`;
  const guide = await context.newPage();
  await guide.goto(guideUrl);
  await grantActiveTab(context, guide, extensionId);
  const guideId = await activeTabId(popup, guide);
  const siteMode = (mode) => siteRequest(popup, guideId, mode);
  const initial = await siteMode('get');
  assert.deepEqual(initial, { ok: true, mode: 'off' });
  const refused = await siteMode('light');
  assert.equal(refused?.ok, false, 'A toolbar activeTab grant must not enable persistent site access');
  assert.match(refused.error, /(?:权限|访问|授权|permission)/i);
  const afterRefusal = await siteMode('get');
  assert.deepEqual(afterRefusal, initial, 'An ungranted site enable attempt should leave the saved mode unchanged');
  await expectMode(popup, guideId, 'toggle', 'compact');
  await waitFor(() => guide.locator('#oversized-image').evaluate(image => getComputedStyle(image).visibility === 'hidden' || getComputedStyle(image).display === 'none'), 'Oversized decorative image should be fully folded before interacting with nearby content');
  await expectMode(popup, guideId, 'deep', 'deep');
  const reader = guide.locator('[data-workveil-reader]');
  await saveReaderSnapshot(reader);
  await reader.locator('[data-reader-close]').click();
  await expectMode(popup, guideId, 'status', 'compact');

  const intro = '#chapter-two-intro';
  const background = '#decorative-background';
  const heading = '#chapter-two h2';
  async function pick(command, selector) {
    const response = await action(popup, guideId, command);
    assert.equal(response?.ok, true, JSON.stringify(response));
    await guide.locator('[data-workveil-picker="hint"]').waitFor();
    await guide.locator(selector).click();
    await guide.locator('[data-workveil-picker="hint"]').waitFor({ state: 'detached' });
    const decision = command.startsWith('keep') ? 'keep' : 'hide';
    await waitFor(async () => (await guide.locator(selector).getAttribute('data-workveil-rule')) === decision,
      `The selected block should receive its ${decision} rule`);
  }

  await pick('keep-site', intro);
  await pick('hide-site', background);
  await pick('keep-page', heading);
  await pick('hide-page', intro);
  await waitFor(async () => !(await guide.locator(intro).isVisible()), 'Page-specific hide should beat site-wide keep');
  await waitFor(async () => !(await guide.locator(background).isVisible()), 'Site hide should affect the guide');

  await expectMode(popup, guideId, 'undo-rule', 'compact');
  await waitFor(() => guide.locator(intro).isVisible(), 'Undo should restore the previous site-wide keep');
  assert.equal(await guide.locator(background).isVisible(), false);
  await pick('hide-page', intro);
  await waitFor(async () => !(await guide.locator(intro).isVisible()), 'Page rule should be reapplied after undo');

  await expectMode(popup, guideId, 'toggle', 'original');
  assert.equal(await guide.locator(intro).isVisible(), true);
  assert.equal(await guide.locator(background).isVisible(), true);

  const sibling = await context.newPage();
  await sibling.goto(`${origin}/guide-copy.html`);
  await grantActiveTab(context, sibling, extensionId);
  const siblingId = await activeTabId(popup, sibling);
  await expectMode(popup, siblingId, 'status', 'original');
  await expectMode(popup, siblingId, 'toggle', 'compact');
  assert.equal(await sibling.locator(intro).isVisible(), true);
  await waitFor(async () => !(await sibling.locator(background).isVisible()), 'Site rule should apply on another path');
  await sibling.close();

  await guide.reload();
  await grantActiveTab(context, guide, extensionId);
  await expectMode(popup, guideId, 'status', 'original');
  await expectMode(popup, guideId, 'toggle', 'compact');
  await waitFor(async () => !(await guide.locator(intro).isVisible()), 'Page rule should survive a reload');
  await waitFor(async () => !(await guide.locator(background).isVisible()), 'Site rule should survive a reload');
  assert.equal(await guide.locator(heading).isVisible(), true);
  assert.deepEqual(await siteMode('off'), initial);
  await guide.close();

  const library = await context.newPage();
  await library.goto(new URL('library.html', popup.url()).href);
  await library.getByRole('button', { name: /Workveil 攻略回归样本/ }).first().click();
  const saved = library.locator('#reader-host [data-block-kind="table"]').filter({ hasText: '阀门参数' });
  await saved.waitFor();
  await library.close();
}

function snapshot(page) {
  return page.evaluate(() => {
    const original = window.fixture;
    const image = document.getElementById('sample-image');
    const note = document.getElementById('note');
    const chapter = document.getElementById('chapter-two');
    return {
      instance: original.instance,
      sameNodes: image === original.image && note === original.note && chapter === original.chapter,
      style: image.style.cssText,
      value: note.value,
      hash: location.hash,
      modeMarker: document.documentElement.getAttribute('data-workveil-mode'),
      chapterTop: chapter.getBoundingClientRect().top,
      imageVisible: image.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        && image.getBoundingClientRect().height > 0,
    };
  });
}

function verifyRestored(current, original) {
  const { chapterTop, ...rest } = current;
  const { chapterTop: originalTop, ...originalRest } = original;
  assert.deepEqual(rest, originalRest);
  assert.ok(Math.abs(chapterTop - originalTop) <= 1, 'Second chapter should stay at the original reading position');
}

test('Workveil browser regression', { timeout: 3_000_000 }, async (t) => {
  const scratch = await mkdtemp(join(tmpdir(), 'workveil-regression-'));
  let context;
  let server;
  try {
    const muteExtension = join(scratch, 'mute-extension');
    const muteExtensionName = 'Workveil regression mute owner';
    await mkdir(muteExtension);
    await Promise.all([
      writeFile(join(muteExtension, 'manifest.json'), JSON.stringify({
        manifest_version: 3,
        name: muteExtensionName,
        version: '1.0',
      })),
      writeFile(join(muteExtension, 'mute.html'), '<!doctype html><title>Independent mute owner</title>'),
    ]);

    const fixtureServer = await startFixtureServer(
      ['phase0.html', 'guide.html', 'forum.html', 'wiki.html', 'selection.html', 'feed.html'],
      { 'guide-copy.html': 'guide.html' },
    );
    ({ server } = fixtureServer);
    const { origin } = fixtureServer;
    const fixtureUrl = origin + '/phase0.html';

    const profile = join(scratch, 'profile');
    const launch = () => launchWorkveil(profile, { extraExtensions: [muteExtension] });
    const browser = await launch();
    ({ context } = browser);
    const { worker, extensionId, popupUrl } = browser;

    const first = await context.newPage();
    const second = await context.newPage();
    const popup = await context.newPage();
    const popupErrors = [];
    popup.on('pageerror', (error) => popupErrors.push(error.message));
    popup.on('console', (message) => {
      if (message.type() === 'error') popupErrors.push(message.text());
    });
    await Promise.all([first.goto(`${fixtureUrl}?tab=1`), second.goto(`${fixtureUrl}?tab=2`)]);
    await first.locator('#note').fill('保留我填的阅读笔记');
    await first.getByRole('link', { name: '第二章' }).click();
    await first.locator('#sample-image').evaluate((image) => image.decode());
    await second.locator('#sample-image').evaluate((image) => image.decode());
    await first.bringToFront();
    await popup.goto(popupUrl);
    const secondId = await activeTabId(popup, second);
    const firstId = await activeTabId(popup, first);
    assert.notEqual(firstId, secondId);
    const original = await snapshot(first);
    assert.equal(original.hash, '#chapter-two');
    assert.equal(original.imageVisible, true);
    assert.ok(Math.abs(original.chapterTop) <= 1, 'Second chapter should start at the viewport top');

    await t.test('the toolbar grant enables the popup to toggle the active tab', async () => {
      const beforeGrant = await action(popup, firstId, 'status');
      assert.equal(beforeGrant?.ok, false, 'The built extension should need a user grant to access the fixture');
      await grantActiveTab(context, first, extensionId);
      // Reload while the fixture tab is still active so the popup resolves it.
      await popup.reload();
      assert.equal(await activeTabId(popup, first), firstId);
      const button = popup.locator('#toggle-mode');
      await waitFor(() => button.isEnabled(), 'Popup toggle should become available');
      await expectMode(popup, firstId, 'status', 'original');
      assert.match(await popup.locator('#mode-description').innerText(), /标准紧凑/);
      assert.match(await popup.locator('#mode-description').innerText(), /深度阅读/);
      assert.ok((await popup.locator('main').innerText()).trim().length > 0);
      if (await captureArtifact(popup.locator('main'), 'phase0-popup.png')) {
        await first.bringToFront();
      }
      await button.evaluate((element) => element.click());
      await waitFor(async () => !(await snapshot(first)).imageVisible, 'Popup should hide the fixture image');
      await waitFor(() => button.isEnabled(), 'Popup should re-enable the toggle after switching');
      await expectMode(popup, firstId, 'status', 'compact');
      await button.evaluate((element) => element.click());
      await waitFor(async () => (await snapshot(first)).imageVisible, 'Popup should restore the fixture image');
      verifyRestored(await snapshot(first), original);
    });

    await t.test('20 toggles preserve the document and isolate tabs', async () => {
      const untouched = await snapshot(second);
      assert.equal(untouched.imageVisible, true);
      const initialChanges = await first.evaluate(() => window.fixture.modeChanges);
      for (let index = 0; index < 20; index++) {
        const light = index % 2 === 0;
        await expectMode(popup, firstId, 'toggle', light ? 'compact' : 'original');
        const current = await snapshot(first);
        assert.equal(current.imageVisible, !light, `Image visibility after toggle ${index + 1}`);
        assert.equal(current.instance, original.instance);
        assert.equal(current.sameNodes, true);
        assert.equal(current.value, original.value);
        assert.equal(current.hash, original.hash);
        assert.equal(current.modeMarker, light ? 'compact' : null);
        assert.equal(await first.evaluate(() => window.fixture.modeChanges), initialChanges + index + 1);
        if (!light) verifyRestored(current, original);
        verifyRestored(await snapshot(second), untouched);
      }
      await expectMode(popup, firstId, 'status', 'original');
      await grantActiveTab(context, second, extensionId);
      await expectMode(popup, secondId, 'status', 'original');
      await first.bringToFront();
    });

    await t.test('the next toggle recovers state after the worker stops', async () => {
      await expectMode(popup, firstId, 'toggle', 'compact');
      const session = await context.newCDPSession(popup);
      let extensionVersion;
      session.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
        extensionVersion = versions.find((version) => version.scriptURL === worker.url()) ?? extensionVersion;
      });
      try {
        await session.send('ServiceWorker.enable');
        await waitFor(() => extensionVersion?.runningStatus === 'running', 'Extension worker should be running');
        // Use the browser lifecycle state because Playwright can reuse its worker handle.
        await session.send('ServiceWorker.stopWorker', { versionId: extensionVersion.versionId });
        await waitFor(() => extensionVersion?.runningStatus === 'stopped', 'Extension worker should stop');
        await expectMode(popup, firstId, 'toggle', 'original');
        await waitFor(() => extensionVersion?.runningStatus === 'running', 'The toggle should wake the worker');
        verifyRestored(await snapshot(first), original);
      } finally {
        await session.detach();
      }
    });

    await t.test('restricted page returns a readable error', async () => {
      const restricted = await context.newPage();
      await restricted.goto('chrome://version/');
      const restrictedId = await activeTabId(popup, restricted);
      assert.notEqual(restrictedId, firstId);
      const response = await action(popup, restrictedId, 'toggle');
      assert.equal(response?.ok, false, JSON.stringify(response));
      assert.equal(typeof response.error, 'string');
      assert.match(response.error, /[一-龥]|\b(?:restricted|protected|access|supported|permission)\b/i);
      const statusResponse = await action(popup, restrictedId, 'status');
      assert.equal(statusResponse?.ok, false, JSON.stringify(statusResponse));
      await popup.reload();
      const status = popup.getByRole('status');
      await waitFor(async () => (await status.getAttribute('data-kind')) === 'error', 'Popup should show the restricted-page error');
      assert.equal(await status.textContent(), statusResponse.error);
      assert.equal(await popup.locator('#toggle-mode').isDisabled(), true);
      verifyRestored(await snapshot(first), original);
    });

    await t.test('Phase 1 guide regression', async (guideTests) => {
      const browserSession = await context.browser().newBrowserCDPSession();
      let muteExtensionId;
      try {
        const { extensions } = await browserSession.send('Extensions.getExtensions');
        muteExtensionId = extensions.find((entry) => entry.name === muteExtensionName)?.id;
      } finally {
        await browserSession.detach();
      }
      assert.ok(muteExtensionId, 'Chromium should load the independent mute owner');
      await verifyGuide(context, popup, extensionId, `${origin}/guide.html`, muteExtensionId, guideTests);
    });
    await t.test('Phase 2 deep reading regression', (deepTests) => verifyDeepReading(context, popup, extensionId, origin, deepTests));
    await t.test('Phase 3 page and site rules survive reload while site automation requires permission', () =>
      verifyRules(context, popup, extensionId, origin));
    await t.test('Phase 4 Studio assembles clips and restores the collection after restart', () =>
      verifyStudio({
        context, popup, extensionId, origin,
        restart: async () => {
          await context.close();
          ({ context } = await launch());
          return context;
        },
      }));
    assert.deepEqual(popupErrors, [], 'Popup console should have no errors');
  } finally {
    await disposeBrowserFixture(context, server, scratch);
  }
});
