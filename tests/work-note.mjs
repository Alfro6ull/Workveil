import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
  action, disposeBrowserFixture, expectMode, exportedMarkdown, launchWorkveil, openFixture,
  saveReaderSnapshot, startFixtureServer, waitFor,
} from './browser-harness.mjs';

let browser, popup, server, origin, scratch;
before(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'workveil-work-note-'));
  ({ server, origin } = await startFixtureServer(['wiki.html', 'forum.html']));
  browser = await launchWorkveil(join(scratch, 'profile'));
  browser.context.setDefaultTimeout(8000);
  popup = await browser.context.newPage();
  await popup.goto(browser.popupUrl);
});
after(() => disposeBrowserFixture(browser?.context, server, scratch));

async function openReader(t, path) {
  const { page, id, reader } = await openFixture(browser.context, popup, browser.extensionId, origin + path);
  t.after(() => page.close());
  await expectMode(popup, id, 'deep', 'deep');
  const toggle = reader.getByRole('button', { name: /工作内容$/ });
  const frame = reader.frameLocator('iframe[title="工作内容"]');
  return { page, id, reader, toggle, frame, input: frame.getByRole('textbox', { name: '工作内容' }) };
}

test('optional work text supports editing, cancelling, folding and removal above the source', async t => {
  const { page, reader, toggle, frame, input } = await openReader(t, '/wiki.html');
  const heading = reader.getByRole('heading', { level: 1 });
  await heading.waitFor();
  assert.equal(await reader.locator('iframe').count(), 0);
  assert.equal(await toggle.innerText(), '插入工作内容');
  await toggle.click();
  await input.waitFor();
  await waitFor(() => input.evaluate(el => el === document.activeElement), 'Opening the editor should focus the text');
  const insert = frame.getByRole('button', { name: '插入正文' });
  const frameBox = await reader.locator('iframe').boundingBox();
  const buttonBox = await insert.boundingBox();
  assert(buttonBox.y + buttonBox.height <= frameBox.y + frameBox.height,
    'The insert button should fit in the iframe as soon as the editor is interactive');
  await input.fill('  \n  ');
  assert(await insert.isDisabled());
  const note = '验收清单\n\n周四前核对 <strong>排期</strong> 与费用。';
  await input.fill(note);
  await insert.click();
  const body = frame.locator('#work-note-content');
  await body.waitFor();
  assert.equal(await body.textContent(), note);
  assert.equal(await body.locator('strong').count(), 0);
  assert((await reader.locator('iframe').boundingBox()).y < (await heading.boundingBox()).y);
  assert.equal(await reader.locator('iframe').evaluate(el => el.contentDocument), null);
  assert(!(await reader.locator('article').textContent()).includes('验收清单'));

  await frame.getByRole('button', { name: '编辑' }).click();
  await input.fill('本次修改作废');
  await input.press('Escape');
  await body.waitFor();
  assert.equal(await body.textContent(), note);
  await frame.getByRole('button', { name: '编辑' }).click();
  await input.fill('已确认交付时间');
  await frame.getByRole('button', { name: '保存修改' }).click();
  await body.waitFor();
  assert.equal(await body.textContent(), '已确认交付时间');
  await frame.getByRole('button', { name: '收起' }).click();
  await reader.getByRole('button', { name: '显示工作内容' }).waitFor();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert(await toggle.evaluate(button => button.matches(':focus')));
  await toggle.click();
  await frame.getByRole('button', { name: '移除' }).click();
  await reader.getByRole('button', { name: '插入工作内容' }).waitFor();
  await toggle.click();
  assert.equal(await input.inputValue(), '');
  await frame.getByRole('button', { name: '取消' }).click();
  await reader.getByRole('button', { name: '插入工作内容' }).waitFor();
  assert.equal(page.url(), origin + '/wiki.html');
});

test('work drafts survive reader updates and mode switches only within the same page', async t => {
  const { page, id, reader, toggle, frame, input } = await openReader(t, '/forum.html');
  await page.setViewportSize({ width: 900, height: 480 });
  const scroll = reader.locator('[data-reader-scroll]');
  const previous = await scroll.evaluate(el => { el.scrollTop = 180; return el.scrollTop; });
  assert(previous > 0);
  await toggle.click();
  await input.fill('仅此页的草稿');
  assert.equal(await scroll.evaluate(el => el.scrollTop), 0);
  await toggle.click();
  assert.equal(await scroll.evaluate(el => el.scrollTop), previous);
  await reader.getByRole('button', { name: '继续编辑工作内容' }).click();
  await expectMode(popup, id, 'cover', 'deep');
  assert(await page.getByRole('dialog', { name: '阅读已暂停' }).isVisible());
  await expectMode(popup, id, 'cover', 'deep');
  assert.equal(await input.inputValue(), '仅此页的草稿');
  await expectMode(popup, id, 'toggle', 'original');
  await expectMode(popup, id, 'deep', 'deep');
  assert.equal(await input.inputValue(), '仅此页的草稿');
  await frame.getByRole('button', { name: '插入正文' }).click();
  await frame.getByRole('heading', { name: '工作记录' }).waitFor();
  await page.locator('#load-reply').evaluate(button => button.click());
  await reader.locator('[data-reader-refresh]').click();
  await reader.getByText('已用北线撤离', { exact: false }).first().waitFor();
  await frame.getByRole('heading', { name: '工作记录' }).waitFor();
  assert.equal(await frame.locator('#work-note-content').textContent(), '仅此页的草稿');
  assert.equal(await scroll.evaluate(el => el.scrollTop), 0);
  await expectMode(popup, id, 'light', 'light');
  await expectMode(popup, id, 'deep', 'deep');
  await frame.getByRole('heading', { name: '工作记录' }).waitFor();

  const other = await openReader(t, '/wiki.html');
  await other.toggle.click();
  assert.equal(await other.input.inputValue(), '');
  await page.bringToFront();
  await page.evaluate(() => history.pushState({}, '', '?article=next'));
  await reader.waitFor({ state: 'detached' });
  await expectMode(popup, id, 'deep', 'deep');
  assert.equal(await reader.locator('iframe').count(), 0);
  await toggle.click();
  assert.equal(await input.inputValue(), '');
  await input.fill('刷新前的草稿');
  await page.reload();
  await expectMode(popup, id, 'deep', 'deep');
  await toggle.click();
  assert.equal(await input.inputValue(), '');
});

test('saving a snapshot, exporting Markdown and capturing to Studio keep the original source', async t => {
  const { page, id, reader, toggle, frame, input } = await openReader(t, '/wiki.html');
  await toggle.click();
  const privateText = '周会专用行程';
  await input.fill(privateText);
  await frame.getByRole('button', { name: '插入正文' }).click();
  await frame.getByRole('heading', { name: '工作记录' }).waitFor();
  const markdown = await exportedMarkdown(page, reader);
  assert(markdown.includes('| 90 级 | 12 秒 | 9 点 |'));
  assert(!markdown.includes(privateText));
  await saveReaderSnapshot(reader);
  const library = await browser.context.newPage();
  t.after(() => library.close());
  await library.goto(browser.extensionUrl + 'library.html');
  await library.getByRole('button', { name: /地下水道阀门 Wiki/ }).first().click();
  const saved = library.locator('#reader-host');
  await saved.getByRole('table').waitFor();
  assert(!(await saved.locator('article').textContent()).includes(privateText));
  assert.equal(await saved.locator('iframe').count(), 0);
  await page.bringToFront();
  const [studio, result] = await Promise.all([browser.context.waitForEvent('page'), action(popup, id, 'capture')]);
  t.after(() => studio.close());
  assert(result.ok);
  const captured = await studio.evaluate(async () => {
    const db = await new Promise(resolve => { const req = indexedDB.open('workveil'); req.onsuccess = () => resolve(req.result); });
    const req = db.transaction('snapshots').objectStore('snapshots').get(new URL(location.href).searchParams.get('source'));
    return new Promise(resolve => { req.onsuccess = () => { db.close(); resolve(req.result); }; });
  });
  assert.match(JSON.stringify(captured.blocks), /阀门参数/);
  assert(!JSON.stringify(captured).includes(privateText));
});
