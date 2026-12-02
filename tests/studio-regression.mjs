import assert from 'node:assert/strict';
import { action, activeTabId, captureArtifact, downloadMarkdown, openFixture, waitFor } from './browser-harness.mjs';

const title = '地下水道作业资料';
const note = '先核对西线入口，再对照阀门冷却。';

async function openStudioWithSources(context, popup, extensionId, origin) {
  let studio;
  for (const fixture of ['wiki', 'guide', 'forum']) {
    const { page, id } = await openFixture(context, popup, extensionId, `${origin}/${fixture}.html?studio`);
    assert.equal(await activeTabId(popup, page), id);
    const [next, response] = await Promise.all([
      context.waitForEvent('page'),
      action(popup, id, 'capture'),
    ]);
    assert.equal(response?.ok, true, JSON.stringify(response));
    await next.waitForURL(/\/studio\.html\?source=/);
    await studio?.close();
    studio = next;
  }
  return studio;
}

async function addClip(studio, name, blockName, count) {
  const source = studio.locator('details.studio-source-card').filter({ hasText: name }).first();
  if (!await source.evaluate((details) => details.open)) await source.locator('summary').click();
  await source.getByRole('checkbox', { name: /^全选/ }).uncheck();
  await source.getByRole('checkbox', { name: blockName }).check();
  await source.getByRole('button', { name: '加入资料集' }).click();
  await waitFor(async () => (await studio.locator('[data-entry-id]').count()) === count, 'Only the selected block should join the collection');
}

function entryOrder(studio) {
  return studio.locator('[data-entry-id]').evaluateAll((entries) => entries.map((entry) => entry.dataset.entryId));
}

export async function createStudioCollection({ context, popup, extensionId, origin }) {
  const studio = await openStudioWithSources(context, popup, extensionId, origin);
  await studio.locator('#studio-new-title').fill(title);
  await studio.locator('#studio-create').click();
  const collection = studio.locator('#studio-collection');
  await waitFor(async () => (await studio.locator('#studio-title').innerText()) === title, 'New collection should become selected');
  const collectionId = await collection.inputValue();
  await addClip(studio, '地下水道阀门 Wiki', /表格.*版本 2\.4 阀门参数表/, 1);
  await addClip(studio, 'Workveil 攻略回归样本', /附件.*地下水道路线/, 2);
  await addClip(studio, '地下水道讨论串', /回复.*确认可走.*阀门冷却/, 3);

  const clips = await entryOrder(studio);
  await studio.locator('#studio-add-note').click();
  await studio.locator('#studio-entry-text').fill(note);
  await studio.locator('#studio-entry-save').click();
  await waitFor(async () => (await entryOrder(studio)).length === 4, 'A new note should appear in the collection');
  const noteId = (await entryOrder(studio)).at(-1);
  const noteEntry = studio.locator(`[data-entry-id="${noteId}"]`);
  assert.match(await noteEntry.innerText(), /先核对西线入口/);
  return { studio, collectionId, clips, noteId, noteEntry };
}

export async function verifyStudio({ context, popup, extensionId, origin, restart }) {
  const { studio, collectionId, clips, noteId, noteEntry } =
    await createStudioCollection({ context, popup, extensionId, origin });
  for (const index of [2, 1, 0]) {
    await noteEntry.locator('[data-entry-action="up"]').press('Enter');
    await waitFor(async () => (await entryOrder(studio))[index] === noteId, 'Moving a note should update the collection order');
  }
  const expectedOrder = [noteId, ...clips];

  const view = studio.locator('#studio-view');
  const entries = studio.locator('#studio-entries');
  for (const mode of ['knowledge', 'notebook', 'document', 'workbook']) {
    await view.selectOption(mode);
    await waitFor(async () => (await entries.getAttribute('data-view')) === mode, 'Changing the view should update the rendered entries');
    assert.deepEqual(await entryOrder(studio), expectedOrder);
  }
  await studio.locator('#studio-layout').selectOption('compare');
  await waitFor(async () => (await entries.getAttribute('data-layout')) === 'compare', 'Comparison layout should be rendered');

  const studioUrl = new URL('studio.html', studio.url()).href;
  const reopenedContext = await restart();
  const reopened = await reopenedContext.newPage();
  await reopened.goto(studioUrl);
  await reopened.locator('#studio-collection').selectOption(collectionId);
  await waitFor(async () => (await entryOrder(reopened)).length === 4, 'The saved collection should reopen after restarting Chromium');
  assert.equal(await reopened.locator('#studio-view').inputValue(), 'workbook');
  assert.equal(await reopened.locator('#studio-layout').inputValue(), 'compare');
  assert.deepEqual(await entryOrder(reopened), expectedOrder);
  const sourceLinks = await reopened.locator('[data-entry-source]').evaluateAll((links) => links.map((link) => link.href));
  assert.deepEqual(sourceLinks, [
    `${origin}/wiki.html?studio#valve`,
    `${origin}/guide.html?studio#map-image`,
    `${origin}/forum.html?studio#post-7`,
  ]);

  await captureArtifact(reopened, 'studio-workbook.png');
  const markdown = await downloadMarkdown(reopened, reopened.locator('#studio-export'));
  assert.ok(markdown.includes(title));
  assert.ok(markdown.includes(note));
  assert.match(markdown, /90 级.*12 秒.*9 点/);
  assert.match(markdown, /地下水道路线/);
  assert.match(markdown, /第 7 楼.*白鹭/);
  assert.doesNotMatch(markdown, /巡路人|先在营地准备照明/);
  const positions = [note, '阀门参数表', '地下水道路线', '第 7 楼'].map((text) => markdown.indexOf(text));
  assert.ok(positions.every((position, index) => position >= 0 && (!index || position > positions[index - 1])));
  for (const link of sourceLinks) {
    const source = new URL(link);
    source.hash = '';
    assert.ok(markdown.includes(source.href), source.href);
  }
  const [sourcePage] = await Promise.all([
    reopenedContext.waitForEvent('page'),
    reopened.locator('[data-entry-source]').last().click(),
  ]);
  await sourcePage.waitForURL(sourceLinks.at(-1));
  assert.match(await sourcePage.locator('#post-7').innerText(), /白鹭/);
}
