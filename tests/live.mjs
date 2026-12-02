// Optional compatibility check on public pages. Kept separate from the offline regression suite.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { action, activeTabId, captureArtifact, expectMode, grantActiveTab, launchWorkveil, waitFor } from './browser-harness.mjs';

const samples = [
  ['轻净化', 'https://wiki.factorio.com/Transport_belt/zh', 'image'],
  ['深度净化', 'https://wiki.factorio.com/Transport_belt/zh', 'table'],
  ['Wiki', 'https://wiki.factorio.com/Transport_belt', 'table'],
  ['攻略', 'https://wiki.factorio.com/Tutorial:Quick_start_guide', 'heading'],
  ['论坛', 'https://forums.factorio.com/viewtopic.php?t=60534', 'reply'],
  ['商店', 'https://store.steampowered.com/app/427520/Factorio/', 'table'],
];

async function verifyLightWiki(page, popup, tabId) {
  const article = page.locator('#mw-content-text');
  const section = article.locator('h2').filter({ hasText: '属性' }).first();
  await section.waitFor();
  const images = article.locator('img');
  const visible = () => images.evaluateAll(nodes => nodes.flatMap(img => {
    const {width, height} = img.getBoundingClientRect();
    return width && height && getComputedStyle(img).visibility === 'visible'
      ? [{width, height, src: img.currentSrc || img.src}] : [];
  }));
  await waitFor(() => images.evaluateAll(nodes => nodes.some(img => img.complete && img.naturalWidth > 200)),
    'Wiki 原图应加载完成');
  const original = await visible();
  const large = original.filter(img => img.width >= 150 && img.height >= 100);
  const figure = article.locator('figure').filter({ has: page.locator('figcaption', { hasText: '每侧放置' }) });
  const gif = figure.locator('img');
  assert(large.length >= 2 && await gif.isVisible(), '原页应有机械臂动图和传送带主图');
  assert.match(await gif.getAttribute('src'), /\.gif(?:$|[?#])/i);
  const originalGif = await gif.elementHandle();
  const url = page.url();
  const parameters = () => section.evaluate(heading => {
    const row = heading.nextElementSibling?.querySelector('tr:last-child');
    return Array.from(row?.cells ?? []).slice(1).map(cell => cell.innerText.trim());
  });
  const originalParameters = await parameters();
  assert.deepEqual(originalParameters, ['15', '1.875', '8', '无']);
  const align = () => section.evaluate(el => window.scrollBy({top: el.getBoundingClientRect().top - 24, behavior: 'instant'}));
  const galleryLink = gif.locator('xpath=ancestor::a[1]');
  const originalHref = await galleryLink.getAttribute('href');
  await align();
  await captureArtifact(page, 'factorio-original-section.png');
  await expectMode(popup, tabId, 'toggle', 'light');
  await align();
  const folded = await visible();
  assert.equal(folded.length, 0, '词条正文的配图应全部收起，仍显示的图片 ' + folded.map(img => img.src).slice(0, 5).join(', '));
  await captureArtifact(page, 'factorio-light-section.png');
  await page.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'}));
  await captureArtifact(page, 'factorio-light-top.png');
  const preview = figure.getByRole('button', {name: /每侧放置/});
  await preview.click();
  assert(await gif.isVisible(), '点击图注应在原页显示原动图');
  assert.equal(page.url(), url);
  assert.equal((await visible()).filter(img => large.some(originalImage => originalImage.src === img.src)).length, 1,
    '一次展开只应显示选中的大图');
  await align();
  await captureArtifact(page, 'factorio-light-open.png');
  await preview.press('Escape');
  assert(!await gif.isVisible());
  assert(await preview.evaluate(button => button === document.activeElement));
  assert.equal((await figure.innerText()).split('每侧放置').length - 1, 1, '图注在页面中只应出现一次');
  assert.equal(await galleryLink.getAttribute('href'), originalHref);
  assert.deepEqual(await parameters(), originalParameters);
  await expectMode(popup, tabId, 'toggle', 'original');
  assert(await originalGif.evaluate(img => img.isConnected && img.getBoundingClientRect().width > 150));
  assert.equal(await article.locator('[data-workveil-image-tools], [data-workveil-image-label]').count(), 0);
  console.log('轻净化', await page.title(), '正文内渲染的图片', original.length, '→', folded.length,
    '；大图', large.length, '→ 0；动图点开、Esc 收起、原链接及原 DOM 均通过');
}
async function verifyWorkNote(page, reader) {
  await page.setViewportSize({ width: 1200, height: 780 });
  const title = reader.locator('[data-reader-document] > h1');
  await title.waitFor();
  assert.equal(await reader.locator('iframe').count(), 0);
  const url = page.url();
  await captureArtifact(page, 'factorio-deep-original.png');
  await reader.getByRole('button', { name: '插入工作内容' }).click();
  const frame = reader.frameLocator('iframe[title="工作内容"]');
  const text = '本周交付安排\n周三核对验收清单，周五前汇总本轮反馈。';
  await frame.getByRole('textbox', { name: '工作内容' }).fill(text);
  await frame.getByRole('button', { name: '插入正文' }).click();
  await frame.getByRole('heading', { name: '工作记录' }).waitFor();
  assert.equal(await frame.locator('#work-note-content').textContent(), text);
  await waitFor(() => reader.locator('iframe').evaluate(el => el.style.height !== ''),
    '工作记录应按内容调整高度');
  assert((await title.boundingBox()).y > (await reader.locator('iframe').boundingBox()).y);
  await captureArtifact(page, 'factorio-deep-work-note.png');
  await frame.getByRole('button', { name: '收起' }).click();
  await reader.getByRole('button', { name: '显示工作内容' }).waitFor();
  assert.equal(page.url(), url);
  assert(await title.isVisible());
}

const only = process.env.WORKVEIL_LIVE_SAMPLE;
const steamFixture = process.env.WORKVEIL_LIVE_STEAM_FIXTURE === '1';
if (only && !samples.some(([label]) => label === only)) throw new Error('未知公开样本：' + only);
const profile = await mkdtemp(join(tmpdir(), 'workveil-public-'));
let context;
try {
  const launch = await launchWorkveil(profile, { extension: process.env.WORKVEIL_EXTENSION_DIR });
  context = launch.context;
  const popup = await context.newPage();
  await popup.goto(launch.popupUrl);
  for (const [label, url, requiredKind] of samples.filter(([label]) => !only || only === label)) {
    const page = await context.newPage();
    try {
      if (label === '商店' && steamFixture) {
        const html = await readFile(new URL('./fixtures/steam-product.html', import.meta.url), 'utf8');
        await page.route(url, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
      }
      const response = await page.goto(url, { waitUntil: 'commit', timeout: 40000 });
      if (!response?.ok()) throw new Error('HTTP ' + response?.status());
      const contentSelector = label === '商店' ? '.sysreq_contents .game_area_sys_req'
        : label === '论坛' ? '.postbody .content' : '#mw-content-text';
      await page.locator(contentSelector).first().waitFor({ state: 'attached', timeout: 20000 });
      if (label === '深度净化') await page.waitForLoadState('load', { timeout: 40000 });
      const originalOffers = label === '商店'
        ? await page.locator('#game_area_purchase :is(.game_purchase_price, .discount_final_price)').evaluateAll(nodes =>
          [...new Set(nodes.filter(node => node.getClientRects().length > 0)
            .map(node => node.innerText.replace(/\s+/g, ' ').trim()).filter(text => /\d/.test(text)))])
        : [];
      await grantActiveTab(context, page, launch.extensionId);
      const id = await activeTabId(popup, page);
      if (label === '轻净化') {
        await page.setViewportSize({width: 1200, height: 720});
        await verifyLightWiki(page, popup, id);
        continue;
      }
      const deep = await action(popup, id, 'deep');
      if (!deep?.ok || deep.mode !== 'deep') throw new Error(deep?.notice || deep?.error || '未生成文稿');
      const reader = page.locator('[data-workveil-reader]');
      await reader.locator('[data-block-kind]').first().waitFor({ state: 'attached', timeout: 8000 });
      const counts = await reader.locator('[data-block-kind]').evaluateAll(nodes => {
        const result = {};
        for (const node of nodes) result[node.dataset.blockKind] = (result[node.dataset.blockKind] || 0) + 1;
        return result;
      });
      console.log(label === '商店' && steamFixture ? '商店（DOM 样本）' : label, await page.title(), JSON.stringify(counts));
      if (!counts[requiredKind]) throw new Error('缺少预期区块 ' + requiredKind);
      if (label === '深度净化') await verifyWorkNote(page, reader);
      if (label === 'Wiki') {
        const links = await reader.locator('table :is(th, td) a[href]').evaluateAll(links => links.map(link => link.href));
        assert(links.some(href => new URL(href).hostname === 'wiki.factorio.com'), '应保留 Wiki 表格中的源链接');
      }
      if (label === '论坛') {
        const replies = reader.locator('[data-block-kind="reply"]');
        assert.match(await replies.first().locator('header').innerText(), /Cyrikyty.*2018-05-21/);
        assert.match((await replies.locator('header').allTextContents()).join('\n'), /回复 Cyrikyty wrote:/);
        assert.match((await reader.locator('[data-block-kind="quote"]').allTextContents()).join('\n'), /Cyrikyty wrote:/);
        const citedReply = replies.filter({ hasText: '回复 Cyrikyty wrote:' }).first();
        await citedReply.locator('[data-reader-locate]').click();
        await waitFor(() => page.locator('#p363986').evaluate(node => {
          const bounds = node.getBoundingClientRect();
          return bounds.bottom > 0 && bounds.top < innerHeight;
        }), '引用者发言应回到源页面永久锚点');
      }
      if (label === '商店') {
        const tables = reader.locator('table');
        const specs = (await tables.allTextContents()).join('\n');
        for (const requirement of [/Windows/, /macOS/, /Linux/, /8\s*GB\b/i]) assert.match(specs, requirement);
        assert(originalOffers.some(value => /\d/.test(value)), '原页没有可核对的数字报价 ' + JSON.stringify(originalOffers));
        for (const offer of originalOffers) {
          if (specs.replace(/\s+/g, ' ').includes(offer)) continue;
          const structure = await page.locator('#game_area_purchase :is(.game_purchase_price, .discount_final_price)').evaluateAll(nodes =>
            nodes.map(node => {
              const path = [];
              for (let el = node; el && el.id !== 'game_area_purchase'; el = el.parentElement) path.push(el.className);
              return [node.textContent.trim(), path];
            }));
          const captured = await tables.filter({ hasText: '页面报价' }).allInnerTexts();
          throw new Error('未保留报价 ' + offer + '。来源结构 ' + JSON.stringify(structure) + '。提取结果 ' + JSON.stringify(captured));
        }
        assert.match(specs, /采集时间\s*\d{4}-\d\d-\d\dT\d\d:\d\d:/);
        if (steamFixture) assert.doesNotMatch(specs, /EUR/, '页面仅显示币种符号时无需推测 ISO 码');
      }
    } catch (error) {
      console.error(label, url, String(error).split('\n')[0]);
      process.exitCode = 1;
    } finally {
      await page.close();
    }
  }
} finally {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
}
