import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { disposeBrowserFixture, expectMode, launchWorkveil, openFixture, startFixtureServer, waitFor } from './browser-harness.mjs';

async function productBrowser(t) {
  const scratch = await mkdtemp(join(tmpdir(), 'workveil-products-'));
  const { origin, server } = await startFixtureServer(['product.html']);
  const app = await launchWorkveil(join(scratch, 'profile'));
  t.after(() => disposeBrowserFixture(app.context, server, scratch));
  await app.context.route('https://www.youtube.com/**', route => route.fulfill({ body: '' }));
  const popup = await app.context.newPage();
  await popup.goto(app.popupUrl);
  return { ...app, popup, origin };
}

test('product sheet retains qualified prices, native actions, responsive media and live updates', async t => {
  const { context, popup, origin, extensionId } = await productBrowser(t);
  const { page, id } = await openFixture(context, popup, extensionId, origin + '/product.html');
  const source = page.locator('.buy_btn');
  const original = await source.elementHandle();
  const main = page.locator('main');
  const html = await main.innerHTML();
  await expectMode(popup, id, 'compact', 'compact');
  const workspace = page.locator('[data-workveil-workspace]');
  const facts = workspace.locator('dl');
  assert.deepEqual(await facts.locator('dd').allTextContents(), ['River Works, Field Notes', 'Windows, Linux', '12 € or more']);
  const purchase = page.getByRole('button', { name: '购买选项', exact: true });
  assert.equal(await source.isVisible(), false);
  await purchase.click();
  await source.click();
  assert.equal(new URL(page.url()).hash, '#checkout');
  await page.getByLabel('Quantity').fill('3');
  await purchase.press('Escape');
  assert.equal(await purchase.getAttribute('aria-expanded'), 'false');
  const media = page.locator('[data-workveil-frame="product-media"]');
  await media.getByRole('heading', { name: '附件' }).waitFor();
  const images = media.getByRole('button', { name: '图片附件（2）' });
  await images.click();
  await media.locator('[data-workveil-group-index="1"]').click();
  assert.ok(await media.locator('img').first().isVisible());
  const video = media.locator('[data-workveil-video-tools]');
  await video.click();
  assert.ok(await media.locator('iframe').isVisible());
  await video.press('Escape');
  assert.equal(await media.locator('iframe').isVisible(), false);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 780 });
    const sizes = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      mediaEnd: document.querySelector('[data-workveil-frame="product-media"]').getBoundingClientRect().bottom,
      bodyStart: document.querySelector('[data-workveil-frame="product-copy"]').getBoundingClientRect().top,
    }));
    assert.equal(sizes.width, width);
    assert.ok(sizes.mediaEnd <= sizes.bodyStart);
  }
  await main.locator('.amount').evaluate(n => { n.textContent = '9 €'; });
  await waitFor(async () => (await facts.innerText()).includes('9 € or more'), 'A changed source price should update the sheet');
  await main.locator('.amount').evaluate(n => { n.textContent = '12 €'; });
  const message = main.locator('.buy_message');
  await message.evaluate(n => n.setAttribute('data-workveil-rule', 'hide'));
  await waitFor(async () => !(await facts.locator('dt').allTextContents()).includes('价格'), 'A hidden offer must not be copied into the sheet');
  assert.equal(await purchase.count(), 0);
  await message.evaluate(n => n.removeAttribute('data-workveil-rule'));
  await purchase.waitFor();
  const capture = await popup.evaluate(tabId => chrome.tabs.sendMessage(tabId, { type:'workveil:page', action:'capture' }), id);
  assert.doesNotMatch(JSON.stringify(capture.snapshot.blocks), /购买选项|产品说明|资料工作台/);
  await workspace.getByRole('button', { name:'站点工具', exact:true }).click();
  assert.ok(await source.isVisible());
  assert.equal(await page.locator('[data-workveil-product-tools], [data-workveil-product-fold]').count(), 0);
  await workspace.getByRole('button', { name:'回到资料页', exact:true }).click();
  await purchase.waitFor();
  await workspace.getByRole('button', { name:'返回原网页', exact:true }).click();
  assert.equal(await main.innerHTML(), html);
  assert.ok(await original.evaluate(n => n === document.querySelector('.buy_btn')));
  assert.equal(await page.getByLabel('Quantity').inputValue(), '3');
});

test('Steam overview uses the product name and its base offer across demo, editions and DLC', async t => {
  const { context, popup, extensionId } = await productBrowser(t);
  const url = 'https://store.steampowered.com/app/427520/Factorio/';
  const html = await readFile(new URL('./fixtures/steam-product.html', import.meta.url), 'utf8');
  await context.route(url, route => route.fulfill({ contentType:'text/html', body: html }));
  const { page, id } = await openFixture(context, popup, extensionId, url);
  const offers = page.locator('#game_area_purchase');
  await offers.evaluate(el => {
    const root = document.createElement('main');
    root.className = 'game_page_background';
    root.append(...document.body.childNodes);
    document.body.append(root);
    el.insertAdjacentHTML('beforebegin', '<div id="page_header_img"><img alt="Product cover"></div><div id="game_highlights"><div class="rightcol"><p>Product description</p></div><div class="leftcol"><div class="highlight_ctn"><img height="80" width="140" alt="Gallery view"><button>Next screenshot</button></div></div></div>');
    const media = root.querySelector('.highlight_ctn');
    media.querySelector('button').onclick = () => { media.querySelector('img').alt = 'Second screenshot'; };
    el.insertAdjacentHTML('afterbegin', '<div class="game_area_purchase_game demo_above_purchase"><h1>Download Demo</h1><span class="game_purchase_price">Free</span></div>');
    el.insertAdjacentHTML('beforeend', '<div class="game_area_purchase_game"><h1>Buy Deluxe Edition</h1><span class="game_purchase_price">89 €</span></div>');
  });
  await expectMode(popup, id, 'compact', 'compact');
  const workspace = page.locator('[data-workveil-workspace]');
  assert.equal(await workspace.locator('.title').innerText(), 'Example Forge');
  assert.deepEqual(await workspace.locator('dd').allTextContents(), ['Example Works', 'Windows, macOS, SteamOS + Linux', '32,--€']);
  const gallery = page.locator('.highlight_ctn');
  const toggle = page.getByRole('button', { name:'截图与视频' });
  await page.setViewportSize({ width:390, height:780 });
  assert.equal(await page.locator('#page_header_img').isVisible(), false);
  assert.equal(await gallery.isVisible(), false);
  await toggle.click();
  await gallery.getByRole('button', { name:'Next screenshot' }).click();
  assert.ok(await gallery.getByRole('img', { name:'Second screenshot' }).isVisible());
  assert.equal(await gallery.locator('[data-workveil-attachment]').count(), 0);
  await toggle.press('Escape');
  assert.equal(await gallery.isVisible(), false);
  await offers.locator('[data-price-final]').evaluate(n => n.remove());
  await waitFor(async () => !(await workspace.locator('dl').innerText()).includes('本体价格'), 'Other offers should not replace a missing base price');
});

test('structured product metadata scopes the offer, omits unknown fields and handles ambiguous quotes', async t => {
  const { context, popup, extensionId, origin } = await productBrowser(t);
  const url = origin + '/catalog';
  await context.route(url, route => route.fulfill({ contentType:'text/html', body:
    '<main itemscope itemtype="https://schema.org/Product"><h1>Field Guide</h1><meta itemprop="author" content="Field Studio"><article itemprop="offers" itemscope itemtype="https://schema.org/Offer"><meta itemprop="price" content="12.00"><meta itemprop="priceCurrency" content="CAD"></article><aside itemscope itemtype="https://schema.org/Product"><meta itemprop="price" content="100"></aside></main>' }));
  const { page, id } = await openFixture(context, popup, extensionId, url);
  await expectMode(popup, id, 'compact', 'compact');
  const facts = page.locator('[data-workveil-workspace]').locator('dl');
  assert.deepEqual(await facts.locator('dd').allTextContents(), ['Field Studio', '12.00 CAD']);
  await page.locator('main > article [itemprop=price]').evaluate(n => n.setAttribute('content', '15.00'));
  await waitFor(async () => (await facts.innerText()).includes('15.00 CAD'), 'Changes to machine-readable prices should be picked up');
  await page.locator('main > article').evaluate(n => n.after(n.cloneNode(true)));
  await waitFor(async () => (await facts.locator('dd').count()) === 1, 'An ambiguous multi-offer page should omit the price');
});

test('Steam quote rows keep each price, discount and native entrance paired through layout and source updates', async t => {
  const { context, popup, extensionId } = await productBrowser(t);
  const url = 'https://store.steampowered.com/app/101/Survey_Atlas/';
  const html = await readFile(new URL('./fixtures/steam-offers.html', import.meta.url), 'utf8');
  await context.route(url, route => route.fulfill({ contentType:'text/html', body:html }));
  const { page, id } = await openFixture(context, popup, extensionId, url);
  const original = await page.locator('#buy-bundle').elementHandle();
  await expectMode(popup, id, 'compact', 'compact');
  const workspace = page.locator('[data-workveil-workspace]');
  const table = workspace.getByRole('table', { name:'报价明细' });
  const rows = table.locator('tbody tr');
  const more = workspace.getByRole('button', { name:'查看其余 2 项' });
  assert.equal(await rows.count(), 5);
  assert.equal(await table.locator('tbody tr:visible').count(), 3);
  await more.click();
  assert.deepEqual(await rows.locator('small').allTextContents(), ['本体','版本','捆绑包','DLC','DLC']);
  assert.deepEqual(await rows.locator('strong').allTextContents(), ['20,00 €','32,00 €','30,00 €','9,00 €','Free']);
  assert.deepEqual(await rows.locator('.offer-sale span').allTextContents(), ['-20%','-40%','-50%']);
  assert.deepEqual(await rows.locator('s').allTextContents(), ['25,00 €','50,00 €','18,00 €']);
  assert.doesNotMatch(await table.innerText(), /Demo|Player Favorite|\(\?\)|79,00|-10%|selectable/);
  assert.equal(await rows.nth(3).getByRole('link').getAttribute('href'), 'https://store.steampowered.com/app/102/Survey_South/');
  await rows.nth(2).getByRole('button').press('Enter');
  assert.ok(await original.evaluate(n => n === document.activeElement));
  assert.equal(await page.locator('body').getAttribute('data-selected'), null);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('body').getAttribute('data-selected'), 'buy-bundle');
  for (const width of [320,390,768,1280]) {
    await page.setViewportSize({ width, height:780 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.ok(await table.locator('tbody tr:visible').count() === 5);
    assert.ok(await table.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  const baseAction = rows.first().getByRole('button');
  await baseAction.focus();
  await page.locator('#base .discount_final_price').evaluate(n => { n.textContent = '19,00 €'; });
  await waitFor(async () => (await rows.first().locator('strong').innerText()) === '19,00 €', 'Live sale price should update its own row');
  assert.equal(await baseAction.evaluate(n => n.getRootNode().activeElement === n), true);
  assert.ok((await workspace.locator('dl').innerText()).includes('19,00 €'));
  await page.locator('#buy-base').evaluate(n => { n.disabled = true; });
  await waitFor(async () => !(await rows.first().getByRole('button').count()), 'Unavailable native purchase action should disappear');
  await page.locator('#south').evaluate(n => n.setAttribute('href', '/app/202/Survey_South/'));
  await waitFor(async () => (await rows.nth(3).getByRole('link').getAttribute('href')).includes('/202/'), 'The DLC should retain its current store destination');
  await page.locator('#south').evaluate(n => n.setAttribute('data-workveil-rule','hide'));
  await waitFor(async () => (await rows.count()) === 4, 'Hidden DLC must leave the sheet');
  await page.locator('#base .discount_final_price').evaluate(n => n.setAttribute('data-workveil-rule','hide'));
  await waitFor(async () => (await rows.count()) === 3, 'Hidden sale price must not fall back to the crossed-out price');
  await page.locator('#buy-edition').evaluate(n => n.replaceWith(n.cloneNode(true)));
  await rows.first().getByRole('button').click();
  assert.ok(await page.locator('#buy-edition').evaluate(n => n === document.activeElement));
  await workspace.getByRole('button',{name:'站点工具'}).click();
  assert.equal(await table.isVisible(), false);
  await workspace.getByRole('button',{name:'回到资料页'}).click();
  await table.waitFor();
  await page.locator('#bundle,#notes').evaluateAll(nodes => nodes.forEach(n => n.remove()));
  await waitFor(async () => !(await table.isVisible()), 'A single named price should not create a comparison');
  await workspace.getByRole('button',{name:'返回原网页'}).click();
  assert.equal(await workspace.count(), 0);
});
