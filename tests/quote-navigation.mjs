import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { disposeBrowserFixture, expectMode, launchWorkveil, openFixture, waitFor } from './browser-harness.mjs';

function thread(nga, second) {
  const posts = (second ? [21,22,23,24,25,26] : [11,12,13,14,15,16]).map(n => {
    const ref = ({ 14:12, 24:14, 25:404 })[n];
    const para = '<p>' + ('记录的原始数值随附在本条发言中。'.repeat(7)) + '</p>';
    const quote = ref ? (nga ? '<div class="quote">' : '<blockquote>') + '<div><cite>' + (nga
      ? '<a class="block_txt" title="打开链接" target="_blank" href="/read.php?tid=42&amp;page=1#pid' + ref + 'Anchor">+</a>'
      : '<a href="/viewtopic.php?p=' + ref + '#p' + ref + '" data-post-id="' + ref + '" aria-label="View quoted post" onclick="if(document.getElementById(hash.substr(1)))href=hash"><i>↑</i></a>') +
      '</cite>一<br>二<br>三<br>四<br>五<br>六<br>七</div>' + (nga ? '</div>' : '</blockquote>') : '';
    const content = quote + para + para;
    if (nga) return '<table class="postbox"><tbody><tr class="postrow"><td class="c1"><div class="posterinfo"><div>' +
      '<a id="postauthor' + n + '" href="#profile"></a></div></div></td><td class="c2"><a id="pid' + n + 'Anchor"></a>' +
      '<span class="posterInfoLine"><a id="postauthor' + n + '" href="#profile">河流' + n + '</a></span>' +
      '<div class="postInfo"><a id="postoptswb' + n + '" href="#tools">#' + n + '</a> <span id="postdate' + n + '">12:30</span></div>' +
      '<div id="postcontent' + n + '" class="postcontent ubbcode">' + content + '</div></td></tr></tbody></table>';
    return '<div class="post" id="p' + n + '"><div class="postbody"><p class="author"><a class="unread" href="#p' + n + '">Post</a>' +
      '<strong><a class="username" href="#profile">River' + n + '</a></strong><time>12:30</time></p><div class="content">' + content + '</div></div></div>';
  }).join('');
  const body = nga ? '<div id="mc"><h1 id="currentTopicName">转运记录</h1><div id="m_posts_c">' + posts + '</div></div>' :
    '<main><h1 class="topic-title">Transfer log</h1>' + posts + '</main>';
  return '<!doctype html><meta charset="utf-8"><title>Transfer log</title><style>.block_txt{height:1.2em}@media(max-width:500px){html{font-size:75px}}</style>' +
    (second ? body : '<template>' + body + '</template><script>setTimeout(()=>document.body.append(document.querySelector("template").content),240)</script>');
}

let app, popup, server, origin, scratch;
before(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'workveil-quote-return-'));
  server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (url.pathname === '/misc/adpage_insert_2.html') {
      return res.end('<title>欢迎访问论坛</title><a href="/read.php?tid=42&amp;topid=14&amp;page=1&amp;via=welcome">进入帖子</a>');
    }
    if (!['/read.php','/viewtopic.php'].includes(url.pathname)) return res.end('<title>Other page</title><main>Another page</main>');
    const consume = url.pathname === '/read.php' && url.searchParams.has('topid')
      ? '<script>history.replaceState(null,"",location.pathname+location.search)</script><script async src="/delayed-asset.js"></script>' : '';
    const welcome = url.searchParams.get('via') === 'welcome'
      ? '<script>if(location.hash)location.replace("/misc/adpage_insert_2.html?"+location.href)</script>' : '';
    res.end(welcome + thread(url.pathname === '/read.php', url.searchParams.has('start') || url.searchParams.get('page') === '2') + consume);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  app = await launchWorkveil(join(scratch, 'profile'));
  app.context.setDefaultTimeout(8000);
  popup = await app.context.newPage();
  await popup.goto(app.popupUrl);
});
after(() => disposeBrowserFixture(app?.context, server, scratch));

for (const nga of [true, false]) {
  test((nga ? 'NGA' : 'phpBB') + ' restores the folded source link after same-page and cross-page jumps', async t => {
    const source = origin + (nga ? '/read.php?tid=42&page=2' : '/viewtopic.php?t=42&start=20');
    const { page, id } = await openFixture(app.context, popup, app.extensionId, source);
    t.after(() => page.close());
    await page.setViewportSize({ width:390, height:780 });
    await expectMode(popup, id, 'compact', 'compact');
    const back = page.locator('.quote-back');
    const citation = n => page.locator('a[data-workveil-quote-source="summary"][href$="#' + (nga ? 'pid' + n + 'Anchor' : 'p' + n) + '"]');
    async function follow(n) {
      const link = citation(n);
      assert.equal(await link.innerText(), '查看原发言');
      assert.equal(await link.locator('..').locator('button').getAttribute('aria-expanded'), 'false');
      const top = await link.evaluate(el => {
        scrollBy({ top:el.getBoundingClientRect().top - 210, behavior:'instant' });
        return el.getBoundingClientRect().top;
      });
      await link.focus();
      await link.press('Enter');
      await page.waitForURL(u => u.hash === (nga ? '#pid' + n + 'Anchor' : '#p' + n));
      await back.waitFor();
      return top;
    }
    async function checkReturn(n, top) {
      const link = citation(n);
      await waitFor(() => link.evaluate((el, y) => document.activeElement === el &&
        Math.abs(el.getBoundingClientRect().top - y) <= 2, top), 'Return should focus the same folded citation at its original height');
      assert.equal(await link.locator('..').locator('button').getAttribute('aria-expanded'), 'false');
    }
    const cross = await follow(14);
    const firstPage = page.url();
    const same = await follow(12);
    await back.click();
    await page.waitForURL(firstPage);
    await checkReturn(12, same);
    await page.reload();
    await back.waitFor();
    await back.click();
    await page.waitForURL(source);
    await checkReturn(14, cross);
    const row = citation(14).locator('..');
    await row.locator('button').click();
    assert.equal(await citation(14).isVisible(), false);
    assert(await page.locator('a[data-workveil-frame="reply-citation"]').first().isVisible());
    await expectMode(popup, id, 'toggle', 'original');
    assert.equal(await page.locator('[data-workveil-quote-row],[data-workveil-quote-source]').count(), 0);
  });

  test((nga ? 'NGA' : 'phpBB') + ' returns through same-page and paginated citations, including after reload', async t => {
    const source = origin + (nga ? '/read.php?tid=42&page=2' : '/viewtopic.php?t=42&start=20');
    const { page, id } = await openFixture(app.context, popup, app.extensionId, source);
    t.after(() => page.close());
    await page.setViewportSize({ width:390, height:780 });
    await expectMode(popup, id, 'compact', 'compact');
    const fragment = n => nga ? 'pid' + n + 'Anchor' : 'p' + n;
    const link = n => page.locator('a[data-workveil-frame="reply-citation"][href$="#' + fragment(n) + '"]');
    const back = page.locator('[data-workveil-workspace] .quote-back');
    const root = page.locator('html');
    async function follow(n) {
      const citation = link(n);
      await citation.locator('xpath=ancestor::*[@data-workveil-quote="closed"][1]/preceding-sibling::*[1]').locator('button').click();
      await citation.evaluate(el => scrollBy({ top:el.getBoundingClientRect().top - 225, behavior:'instant' }));
      const y = await citation.evaluate(el => el.getBoundingClientRect().top);
      assert((await citation.boundingBox()).height >= 20);
      await citation.focus();
      await citation.press('Enter');
      await page.waitForURL(u => u.hash === '#' + fragment(n));
      await back.waitFor();
      return y;
    }
    async function returned(n, y) {
      const citation = link(n);
      await waitFor(() => citation.evaluate((el, top) =>
        document.activeElement === el && Math.abs(el.getBoundingClientRect().top - top) <= 2, y), 'The same citation should regain focus and its reading position');
    }
    assert.equal(await root.evaluate(el => getComputedStyle(el).fontSize), '16px');
    const sourceOffset = await follow(14);
    const quotedPage = page.url();
    const outer = nga ? '#24' : 'River24';
    assert((await back.innerText()).includes(outer));
    const performanceStart = await page.evaluate(() => performance.timeOrigin);
    const nestedOffset = await follow(12);
    assert.equal(await page.evaluate(() => performance.timeOrigin), performanceStart);
    assert((await back.innerText()).includes(nga ? '#14' : 'River14'));
    await back.click();
    await page.waitForURL(quotedPage);
    await returned(12, nestedOffset);
    assert((await back.innerText()).includes(outer));

    await page.reload();
    await back.waitFor();
    assert((await back.innerText()).includes(outer));
    await back.click();
    await page.waitForURL(source);
    await returned(14, sourceOffset);
    assert.equal(await back.isVisible(), false);
    assert.deepEqual(await popup.evaluate(async () => (await chrome.permissions.getAll()).origins ?? []), []);
    await waitFor(() => popup.evaluate(async tab => !(('workveil:quote-tab:' + tab) in await chrome.storage.session.get()), id), 'The completed trail should be cleared');
    await expectMode(popup, id, 'toggle', 'original');
    assert.equal(await link(14).count(), 0);
  });
}

test('NGA restores the exact topid before slow assets load when the site consumes the fragment', async t => {
  const source = origin + '/read.php?tid=42&page=2';
  const { page, id } = await openFixture(app.context, popup, app.extensionId, source);
  t.after(() => page.close());
  let release;
  const ready = new Promise(resolve => { release = resolve; });
  t.after(() => release());
  await page.route('**/delayed-asset.js', route => ready.then(() => route.fulfill({ contentType:'text/javascript', body:'' })).catch(() => {}));
  await page.locator('#postcontent24 cite a').evaluate(a => {
    a.href = '/read.php?tid=42&topid=14&page=1#pid14Anchor';
  });
  await expectMode(popup, id, 'compact', 'compact');
  const link = page.locator('#postcontent24 a[data-workveil-quote-source="summary"]');
  await link.click({ noWaitAfter:true });
  await page.waitForURL(origin + '/read.php?tid=42&topid=14&page=1', { waitUntil:'domcontentloaded' });
  const back = page.getByRole('button', { name:'↩ 返回 #24' });
  await back.waitFor();
  await waitFor(() => page.locator('#postoptswb14').evaluate(n => n === document.activeElement), 'The recorded target should still receive focus');
  assert.equal(await page.evaluate(() => document.readyState), 'interactive');
  release();
  await back.click();
  await page.waitForURL(source);
  await waitFor(() => link.evaluate(n => n === document.activeElement), 'The folded shortcut should regain focus');
});

test('NGA retains the return position through its welcome page only for the exact pending topic URL', async t => {
  const source = origin + '/read.php?tid=42&page=2';
  const target = origin + '/read.php?tid=42&topid=14&page=1&via=welcome';
  const { page, id } = await openFixture(app.context, popup, app.extensionId, source);
  t.after(() => page.close());
  const native = page.locator('#postcontent24 cite a');
  const link = page.locator('#postcontent24 a[data-workveil-quote-source="summary"]');
  async function enterWelcome() {
    await native.evaluate((el, url) => { el.href = url + '#pid14Anchor'; }, target);
    await link.waitFor();
    await waitFor(() => link.evaluate((el, url) => el.href === url + '#pid14Anchor', target), 'The shortcut should follow the current native link');
    await link.click();
    await page.waitForURL(u => u.pathname === '/misc/adpage_insert_2.html');
    assert.equal(await page.locator('[data-workveil-workspace]').count(), 0);
  }
  await expectMode(popup, id, 'compact', 'compact');
  await enterWelcome();
  await page.getByRole('link', { name:'进入帖子' }).click();
  await page.waitForURL(target);
  const back = page.getByRole('button', { name:'↩ 返回 #24' });
  await back.waitFor();
  await waitFor(() => page.locator('#postoptswb14').evaluate(n => n === document.activeElement), 'The real destination should receive focus');
  await back.click();
  await page.waitForURL(source);
  await waitFor(() => link.evaluate(n => n === document.activeElement), 'The folded source should regain focus');
  await enterWelcome();
  await page.goto(origin + '/misc/adpage_insert_2.html?' + origin + '/read.php?tid=99&page=1');
  await waitFor(() => popup.evaluate(async tab => !(('workveil:quote-tab:' + tab) in await chrome.storage.session.get()), id),
    'An intermediate page leading to a different topic must release the handoff');
});

test('a citation trail stays in its own tab and is dropped on unrelated navigation', async t => {
  const url = origin + '/viewtopic.php?t=42&start=20';
  const { page, id } = await openFixture(app.context, popup, app.extensionId, url);
  t.after(() => page.close());
  await expectMode(popup, id, 'compact', 'compact');
  await page.locator('#p24 button[data-workveil-quote-tools]').click();
  await page.locator('#p24 cite a').click();
  const back = page.locator('[data-workveil-workspace] .quote-back');
  await back.waitFor();
  const other = await openFixture(app.context, popup, app.extensionId, page.url());
  t.after(() => other.page.close());
  await expectMode(popup, other.id, 'compact', 'compact');
  assert.equal(await other.page.locator('[data-workveil-workspace] .quote-back').isVisible(), false);
  const quoted = page.url();
  await page.goto(origin + '/elsewhere');
  await waitFor(() => popup.evaluate(async tab => !(('workveil:quote-tab:' + tab) in await chrome.storage.session.get()), id), 'Ordinary browsing should release the handoff');
  await page.goto(quoted);
  assert.equal(await page.locator('[data-workveil-workspace]').count(), 0);
});

test('a missing cited post still offers a way back and modified clicks retain native new-tab behavior', async t => {
  const source = origin + '/read.php?tid=42&page=2';
  const { page, id } = await openFixture(app.context, popup, app.extensionId, source);
  t.after(() => page.close());
  await expectMode(popup, id, 'compact', 'compact');
  const post = page.locator('#postcontent25');
  const shortcut = post.locator('a[data-workveil-quote-source="summary"]');
  const [separate] = await Promise.all([app.context.waitForEvent('page'), shortcut.click({ modifiers:['ControlOrMeta'] })]);
  try {
    await separate.waitForURL(u => u.hash === '#pid404Anchor');
    assert.equal(page.url(), source);
    assert.equal(await page.locator('.quote-back').isVisible(), false);
  } finally {
    await separate.close();
  }
  await post.locator('[data-workveil-quote-tools]').click();
  const link = post.locator('a[data-workveil-frame="reply-citation"]');
  await link.click();
  await page.waitForURL(u => u.hash === '#pid404Anchor');
  const back = page.getByRole('button', { name:/返回 #25/ });
  await back.waitFor();
  assert.equal(await page.locator('#pid404Anchor').count(), 0);
  await back.click();
  await page.waitForURL(source);
  await link.waitFor();
  await waitFor(() => link.evaluate(el => el === document.activeElement), 'Returning from a missing post should still focus the source');
});

test('browser Back returns to the citation even when the source URL already contains a post fragment', async t => {
  const source = origin + '/viewtopic.php?p=14#p14';
  const { page, id } = await openFixture(app.context, popup, app.extensionId, source);
  t.after(() => page.close());
  await expectMode(popup, id, 'compact', 'compact');
  await page.locator('#p14 [data-workveil-quote-tools]').click();
  const link = page.locator('#p14 cite a');
  const top = await link.evaluate(el => {
    scrollBy({ top:el.getBoundingClientRect().top - 205, behavior:'instant' });
    return el.getBoundingClientRect().top;
  });
  await link.click();
  await page.waitForURL(u => u.hash === '#p12');
  await page.goBack();
  await page.waitForURL(source);
  await waitFor(() => link.evaluate((el, y) => el === document.activeElement && Math.abs(el.getBoundingClientRect().top - y) <= 2, top), 'Browser Back should restore the original anchor and focus');
});
