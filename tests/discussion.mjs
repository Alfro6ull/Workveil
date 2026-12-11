import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { disposeBrowserFixture, expectMode, launchWorkveil, openFixture, startFixtureServer, waitFor } from './browser-harness.mjs';

let app, popup, server, origin, scratch;
before(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'workveil-forums-'));
  ({ server, origin } = await startFixtureServer(['nga-discussion.html', 'phpbb-discussion.html', 'forum.html']));
  app = await launchWorkveil(join(scratch, 'profile'));
  app.context.setDefaultTimeout(8000);
  popup = await app.context.newPage();
  await popup.goto(app.popupUrl);
});
after(() => disposeBrowserFixture(app?.context, server, scratch));

async function openThread(t, name) {
  const fixture = await openFixture(app.context, popup, app.extensionId, origin + '/' + name);
  t.after(() => fixture.page.close());
  return { ...fixture, workspace:fixture.page.locator('[data-workveil-workspace]') };
}

async function capture(id) {
  const response = await popup.evaluate(tab => chrome.tabs.sendMessage(tab, { type:'workveil:page', action:'capture' }), id);
  assert.equal(response.snapshot?.kind, 'discussion');
  return response.snapshot;
}

async function addNgaMobileControls(page) {
  await page.evaluate(() => {
    window.floorClicks = [];
    const icon = (d, box = '0 0 16 16') => '<svg class="iconfont" viewBox="' + box + '"><path d="' + d + '"/></svg>';
    const up = icon('M0 8L4 0'), down = icon('M0 0L4 8');
    for (const cell of document.querySelectorAll('td.c2')) {
      const n = cell.querySelector('.postcontent').id.slice('postcontent'.length);
      const info = cell.querySelector('.postInfo');
      info.insertAdjacentHTML('beforebegin', '<span class="posterInfoLine"><span class="right"><a name="l' + n +
        '" href="#options" class="postbtmb" onclick="void document.getElementById(\'allBtnSwll' + n + '\')">⋮</a></span>' +
        '<a href="#profile" id="postauthor' + n + '">巡路人 ' + n + '</a></span>');
      info.insertAdjacentHTML('afterbegin', '<a href="#floor' + n + '" id="postoptswb' + n + '">#' + n + '</a>');
      info.insertAdjacentHTML('beforeend', '<div style="display:none" class="goodbad"><a title="支持">' + up +
        '</a><a title="反对">' + down + '</a></div>');
      cell.insertAdjacentHTML('beforeend', '<div class="posterInfoLine posterInfoLineB"' + (n === '22' ? ' id="native-actions-22"' : '') +
        '><a class="postbtmb" href="#more" id="allBtnSwll' + n + '">' + icon('M2 2L3 3') + '</a>' +
        '<span><a class="postbtmb" href="#support">' + up + '</a><a class="postbtmb" href="#total"><span class="recommendvalue">2</span></a>' +
        '<a class="postbtmb" href="#oppose">' + down + '</a></span><a class="postbtmb" href="#share">' +
        icon('M1 2L4 1', '0 0 913 1000') + '</a></div>');
    }
    document.addEventListener('click', e => {
      const control = e.target.closest('.posterInfoLineB a');
      if (!control) return;
      e.preventDefault();
      window.floorClicks.push(control.hash);
      if (control.hash === '#support') control.parentElement.querySelector('.recommendvalue').textContent = '3';
      if (control.hash === '#more') {
        const dialog = document.createElement('div');
        dialog.className = 'single_ttip2 commonwindow';
        dialog.id = 'commonwindow42';
        dialog.style.minWidth = '418px';
        dialog.innerHTML = '<div class="div1"><div class="div2"><div class="div3"><span class="group halfmenu">' +
          '<a class="postbtmb" href="#forward" style="width:0.88rem"><span style="font-size:0.2rem">转发</span></a></span></div></div></div>';
        document.body.append(dialog);
      }
    });
  });
}

test('NGA mobile floor controls retain native events, focus, popups and the original layout', async t => {
  const { page, id, workspace } = await openThread(t, 'nga-discussion.html');
  await page.setViewportSize({ width:390, height:780 });
  await addNgaMobileControls(page);
  const source = page.locator('#mc');
  const before = await source.innerHTML();
  const post = page.locator('table.postbox').filter({ has:page.locator('#pid120Anchor') });
  const bar = post.locator('.posterInfoLineB');
  const button = post.getByRole('button', { name:'楼层操作' });
  const nativeSupport = await bar.locator('[href="#support"]').elementHandle();
  await expectMode(popup, id, 'compact', 'compact');
  assert.equal(await page.getByRole('button', { name:'楼层操作' }).count(), 3);
  assert.equal(await bar.isVisible(), false);
  assert.equal(await button.getAttribute('aria-controls'), await bar.getAttribute('id'));
  await button.focus();
  await button.press('Space');
  await button.press('Tab');
  const more = bar.getByRole('link', { name:'更多', exact:true });
  assert(await more.evaluate(n => n === document.activeElement));
  await more.press('Escape');
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert(await button.evaluate(n => n === document.activeElement));
  await button.click();
  const support = bar.getByRole('link', { name:'支持', exact:true });
  assert(await nativeSupport.evaluate(n => n === document.querySelector('[href="#support"]')));
  await support.click();
  assert.deepEqual(await page.evaluate(() => window.floorClicks), ['#support']);
  assert.equal(await bar.locator('.recommendvalue').innerText(), '3');
  await bar.locator('.recommendvalue').evaluate(n => { n.textContent = '2'; });
  await more.click();
  const dialog = page.locator('#commonwindow42');
  // Allow a full workspace refresh to classify the new top-level native window.
  await page.setViewportSize({ width:389, height:780 });
  await page.waitForTimeout(150);
  const forward = dialog.getByRole('link', { name:'转发' });
  assert(await forward.isVisible());
  assert((await dialog.boundingBox()).width <= 389 && (await forward.boundingBox()).height >= 32);
  assert(Number.parseFloat(await forward.locator('span').evaluate(n => getComputedStyle(n).fontSize)) >= 13);
  await forward.click();
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  await dialog.evaluate(n => n.remove());
  const other = page.locator('#native-actions-22').locator('xpath=preceding-sibling::button[1]');
  await other.click();
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert.equal(await other.getAttribute('aria-expanded'), 'true');
  await post.locator('.postInfo').click({ position:{ x:1,y:1 } });
  assert.equal(await other.getAttribute('aria-expanded'), 'false');
  const snapshot = await capture(id);
  assert(!JSON.stringify(snapshot.blocks).includes('楼层操作'));
  await workspace.getByRole('button', { name:'站点工具' }).click();
  assert.equal(await page.locator('[data-workveil-floor-tools]').count(), 0);
  assert(await bar.isVisible());
  await workspace.getByRole('button', { name:'回到资料页' }).click();
  await button.waitFor();
  for (const width of [320, 640, 641, 1280, 390]) {
    await page.setViewportSize({ width, height:780 });
    await waitFor(async () => await button.count() === (width <= 640 ? 1 : 0), 'Only narrow pages should receive the floor disclosure');
    assert.equal(await bar.isVisible(), width > 640);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await expectMode(popup, id, 'toggle', 'original');
  assert.equal(await source.innerHTML(), before);
});

test('changing a native NGA toolbar or applying a rule reconciles just the affected floor', async t => {
  const { page, id } = await openThread(t, 'nga-discussion.html');
  await page.setViewportSize({ width:390, height:780 });
  await addNgaMobileControls(page);
  const bar = page.locator('#native-actions-22');
  const original = await bar.evaluate(n => n.outerHTML);
  await expectMode(popup, id, 'compact', 'compact');
  const button = page.locator('button[aria-controls="native-actions-22"]');
  await button.click();
  await bar.locator('[href="#support"]').evaluate(n => n.setAttribute('data-workveil-rule','keep'));
  await waitFor(async () => await button.count() === 0, 'A kept action should retain its native toolbar');
  assert(await bar.isVisible());
  assert.equal(await page.getByRole('button', { name:'楼层操作' }).count(), 2);
  await bar.locator('[href="#support"]').evaluate(n => n.removeAttribute('data-workveil-rule'));
  await button.waitFor();
  await bar.evaluate(n => { n.style.display = 'none'; });
  await waitFor(async () => await button.count() === 0, 'A toolbar hidden by the site must lose its disclosure');
  await bar.evaluate(n => n.removeAttribute('style'));
  await button.waitFor();
  await button.click();
  await bar.evaluate((n, html) => { n.outerHTML = html.replace('>2</span>', '>7</span>'); }, original);
  await waitFor(async () => await button.getAttribute('aria-expanded') === 'false', 'A new native toolbar should start closed');
  assert.equal(await button.count(), 1);
  await button.click();
  assert.equal(await bar.locator('.recommendvalue').innerText(), '7');
  await bar.getByRole('link', { name:'反对', exact:true }).click();
  assert.deepEqual(await page.evaluate(() => window.floorClicks), ['#oppose']);
  await bar.evaluate(n => n.remove());
  await waitFor(async () => await button.count() === 0, 'Removing a native toolbar must remove its disclosure');
  await expectMode(popup, id, 'toggle', 'original');
  assert.equal(await bar.count(), 0);
  assert.equal(await page.locator('[data-workveil-floor-tools],[data-workveil-floor-actions]').count(), 0);
});

test('NGA keeps native floors, authors, quote targets and pagination across layout changes', async t => {
  const { page, id, workspace } = await openThread(t, 'nga-discussion.html?page=2');
  const source = page.locator('#mc');
  const before = await source.innerHTML();
  const quote = page.locator('#nested');
  const originalQuote = await quote.elementHandle();
  await expectMode(popup, id, 'compact', 'compact');
  assert.equal(await workspace.getByRole('heading', { level:1 }).innerText(), '分流记录');
  assert.equal(await workspace.locator('.post-count').innerText(), '本页 3 条发言');
  assert.deepEqual(await workspace.locator('nav .links button').allTextContents(), ['概览', '#20 · UID:12345678', '#22 · 青禾', '#23 · 青禾']);
  assert.equal(await page.getByRole('link', { name:'下一页' }).isVisible(), true);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height:780 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (width <= 390) {
      const author = await page.locator('#postauthor20').boundingBox();
      const floor = await page.locator('[name="l20"]').boundingBox();
      const time = await page.locator('#postdate20').boundingBox();
      assert(Math.abs(author.y - floor.y) < 8 && time.y >= author.y + author.height - 1);
    }
  }
  const toggle = page.locator('[data-workveil-quote-tools]');
  assert.equal(await toggle.count(), 1);
  assert.equal(await toggle.getAttribute('aria-controls'), 'nested');
  assert.equal(await quote.isVisible(), false);
  assert(await page.locator('#short').isVisible() && await page.locator('#quote-only').isVisible());
  await toggle.click();
  assert(await originalQuote.evaluate(node => node === document.getElementById('nested')));
  const permalink = quote.getByRole('link', { name:'查看原楼层' });
  await permalink.click();
  assert.equal(new URL(page.url()).hash, '#pid120Anchor');
  await permalink.press('Escape');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert(await toggle.evaluate(button => button === document.activeElement));

  const snapshot = await capture(id);
  assert.equal(snapshot.title, '分流记录');
  const replies = snapshot.blocks.filter(b => b.kind === 'reply');
  assert.deepEqual(replies.map(b => b.floor), ['#20', '#22', '#23']);
  assert.deepEqual([replies[1].author, replies[1].time, replies[1].anchor.fragment], ['青禾', '2026-10-12 10:15', 'pid122Anchor']);
  assert.equal(replies[1].text, '已补上新的读数。');
  const quotes = snapshot.blocks.filter(b => b.kind === 'quote');
  assert.equal(quotes.length, 3);
  assert(quotes.some(b => b.inline.some(part => part.href === origin + '/nga-discussion.html?page=2#pid120Anchor')));
  assert(!snapshot.blocks.some(b => /下一页|引用 ·/.test(b.text)));

  await page.locator('#postauthor22').evaluate(n => { n.textContent = '新署名'; });
  const link = workspace.getByRole('button', { name:'#22 · 新署名', exact:true });
  await link.waitFor();
  await link.click();
  await page.locator('#postauthor22').evaluate(n => { n.textContent = '青禾'; });
  await workspace.getByRole('button', { name:'#22 · 青禾', exact:true }).waitFor();
  await workspace.getByRole('button', { name:'站点工具' }).click();
  assert.equal(await toggle.count(), 0);
  assert(await quote.isVisible());
  await workspace.getByRole('button', { name:'回到资料页' }).click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await expectMode(popup, id, 'toggle', 'original');
  assert.equal(await source.innerHTML(), before);
  assert(await originalQuote.evaluate(node => node.isConnected));
});

test('phpBB shows mobile authors, keeps distinct subjects and honours rules inside quotes', async t => {
  const { page, id, workspace } = await openThread(t, 'phpbb-discussion.html');
  await page.setViewportSize({ width:320, height:780 });
  const name = page.locator('#p10 a.username');
  assert.equal(await name.isVisible(), false);
  await expectMode(popup, id, 'compact', 'compact');
  assert(await name.isVisible() && await page.locator('#p11 .author strong').isVisible());
  assert(await page.locator('#p10 time').isVisible());
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height:780 });
    const control = await page.locator('#p10 .post-buttons a').boundingBox();
    for (const target of [name, page.locator('#p10 time')]) {
      const box = await target.boundingBox();
      assert(box.x + box.width <= control.x || box.y >= control.y + control.height, 'The quote action must leave room for both author and time');
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  assert.equal(await page.locator('#p10 h3').isVisible(), false);
  assert(await page.locator('#p10 .unread').isVisible() && await page.locator('#p11 h3').isVisible());
  const quote = page.locator('#quoted');
  const toggle = page.locator('[data-workveil-quote-tools]');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  const citation = quote.locator('a');
  await citation.evaluate(a => a.setAttribute('data-workveil-rule', 'keep'));
  await waitFor(async () => await toggle.count() === 0 && await quote.isVisible(), 'A rule inside a quote must take precedence over folding');
  await citation.click();
  assert.equal(new URL(page.url()).hash, '#p10');
  await quote.evaluate(node => node.setAttribute('data-workveil-rule', 'hide'));
  await name.evaluate(node => node.setAttribute('data-workveil-rule', 'hide'));
  const nav = workspace.locator('nav .links button');
  await waitFor(async () => (await nav.allTextContents())[1] === '1', 'Hidden author names must disappear from the outline');
  const snap = await capture(id);
  assert.equal(snap.blocks.filter(b => b.kind === 'quote').length, 0);
  assert.equal(snap.blocks.find(b => b.kind === 'reply').author, undefined);
  const reply = snap.blocks.find(b => b.kind === 'reply' && b.author === 'Guest');
  assert.equal(reply.text, 'The second reading is ready for Brook.');
  assert(reply.inline.some(part => part.text === 'Brook' && part.href.endsWith('#other-profile')));
  await expectMode(popup, id, 'toggle', 'original');
  assert.equal(await name.isVisible(), false);
});

test('a quoted name, date and floor never become the speaker metadata for an unsigned post', async t => {
  const { page, id, workspace } = await openThread(t, 'forum.html');
  await page.evaluate(() => {
    const post = document.createElement('article');
    post.setAttribute('data-forum-post', '');
    post.innerHTML = '<div data-post-body><blockquote><a rel="author">被引用人</a><time>昨日</time><span class="floor">#99</span></blockquote>补充记录。</div>';
    document.querySelector('main').append(post);
  });
  await expectMode(popup, id, 'compact', 'compact');
  assert.equal((await workspace.locator('nav .links button').allTextContents()).at(-1), '3');
  const snap = await capture(id);
  const reply = snap.blocks.find(b => b.kind === 'reply' && b.text === '补充记录。');
  assert(reply && !reply.author && !reply.time && !reply.floor);
  assert(snap.blocks.some(b => b.kind === 'quote' && b.text.includes('被引用人')));
});

test('legacy phpBB links require a unique earlier same-author passage and update when the thread changes', async t => {
  const { page, id } = await openThread(t, 'phpbb-discussion.html');
  await page.evaluate(() => {
    const main = document.querySelector('main');
    const data = 'The west entrance recorded forty transfers after the counter was reset. ';
    const whole = 'The east entrance recorded exactly seventeen transfers.';
    const other = 'The third entrance used an independent counter during the same shift.';
    const citation = (name, words) => '<blockquote><div><cite>' + name + ' wrote:</cite>' + words + '</div></blockquote>';
    function add(id, name, html) {
      const post = document.createElement('div');
      post.id = 'p' + id;
      post.className = 'post';
      post.innerHTML = '<div class="postbody"><p class="author"><strong><a class="username" href="#user">' + name +
        '</a></strong></p><div class="content">' + html + '</div></div>';
      main.append(post);
    }
    add(20, 'Brook', '<b>First reading.</b> ' + data.repeat(3));
    add(21, 'Brook', whole);
    add(22, 'Lake', other);
    add(23, 'Brook', citation('Lake', other) + 'I checked the record.');
    add(24, 'River', citation('Brook', data.repeat(3)) + citation('Brook', data.repeat(3)) + 'Two transcriptions.');
    add(25, 'River', citation('Brook', whole) + 'Exact.');
    add(26, 'River', citation('Brook', data.trim()) + citation('Brook', other) + citation('Newcomer', whole) +
      '<blockquote><cite>Brook wrote:</cite><span hidden>' + whole + '</span></blockquote> No unique passage.');
    add(27, 'Newcomer', whole);
    add(28, 'River', '<blockquote><div><cite>Anonymous wrote:</cite>' + citation('Lake', other) +
      '</div></blockquote> A nested quotation.');
  });
  const main = page.locator('main');
  const before = await main.innerHTML();
  await expectMode(popup, id, 'compact', 'compact');
  const folded = page.locator('#p24 [data-workveil-quote-source="summary"]');
  assert.equal(await folded.count(), 2);
  assert.deepEqual(await folded.evaluateAll(nodes => nodes.map(n => n.hash)), ['#p20','#p20']);
  const second = folded.nth(1);
  await second.click();
  await page.waitForURL(u => u.hash === '#p20');
  await page.locator('.quote-back').click();
  await waitFor(() => second.evaluate(n => n === document.activeElement), 'The second occurrence should regain focus');
  assert.equal(await second.locator('..').locator('button').getAttribute('aria-expanded'), 'false');
  const short = page.locator('#p25 [data-workveil-quote-source="matched"]');
  assert.equal(await short.getAttribute('href'), '#p21');
  assert.equal(await short.innerText(), '定位本页原文');
  await short.click();
  await page.waitForURL(u => u.hash === '#p21');
  await page.locator('.quote-back').click();
  await waitFor(() => short.evaluate(n => n === document.activeElement), 'The inline match should regain focus');
  assert.equal(await page.locator('#p26 [data-workveil-quote-source]').count(), 0);
  assert.equal(await page.locator('#p28 [data-workveil-quote-source="summary"]').count(), 0);
  assert.equal(await page.locator('#p28 blockquote blockquote a[data-workveil-quote-source]').getAttribute('href'), '#p22');
  assert(!JSON.stringify(await capture(id)).includes('定位本页原文'));

  const source = page.locator('#p21 .content');
  await source.evaluate(n => n.setAttribute('hidden', ''));
  await waitFor(async () => !(await short.count()), 'A hidden original should remove its match');
  await source.evaluate(n => n.removeAttribute('hidden'));
  await short.waitFor();
  const duplicate = page.locator('#p19');
  await page.locator('#p20').evaluate(n => {
    const copy = n.cloneNode(true);
    copy.id = 'p19';
    copy.querySelector('.content').textContent = document.querySelector('#p21 .content').textContent + ' A duplicate paragraph.';
    n.before(copy);
  });
  await waitFor(async () => !(await short.count()), 'An exact match plus a second containing post is ambiguous');
  await duplicate.evaluate(n => n.remove());
  await short.waitFor();
  await expectMode(popup, id, 'toggle', 'original');
  assert.equal(await main.innerHTML(), before);
});
