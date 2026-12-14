/** Exercise visible gallery, photo and video filters on a library-ux fixture. */
import assert from 'node:assert/strict';
import { credentials as c, unlock } from './browser-fixture.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
assert.equal(new URL(c.daemon_url).origin, 'http://127.0.0.1:18080');
const id = process.env.VISIONSY_QUALITY_GALLERY_ID;
assert.match(id || '', /^[1-9][0-9]*$/);
const response = await fetch(c.daemon_url + '/api/management/v1/galleries/' + id, {
  headers: { Authorization: 'Bearer ' + c.api_key, Accept: 'application/json' },
});
assert.ok(response.ok);
const { data: g } = await response.json();
assert.match(g.relative_path, /^quality-[0-9]+$/);
const mark = g.relative_path.slice(8),
  tag = '校园标签' + mark;
assert.ok(g.tags.includes(tag));
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
try {
  const p = await b.newPage();
  await p.goto(c.dashboard_url);
  await unlock(p);
  const form = p.locator('#search-form'),
    cards = p.locator('.media-card'),
    keyword = form.locator('[name=q]'),
    exact = form.locator('[name=tag]');
  const save = async () => {
    await p.locator('#edit-form [type=submit]').click();
    await p.locator('#dialog').waitFor({ state: 'hidden' });
  };
  const filter = async () => {
    await form.locator('[type=submit]').click();
  };
  await p.locator('a.nav-link[href="#galleries"]').click();
  await keyword.fill(mark + ' 独有说明');
  await filter();
  const row = p.locator('tr').filter({ hasText: g.name });
  await row.locator('.tag-button', { hasText: tag }).click();
  await p.waitForFunction((t) => document.querySelector('#search-form [name=tag]')?.value === t, tag);
  assert.equal(await keyword.inputValue(), mark + ' 独有说明');
  await row.locator('[data-action=browse]').click();
  await cards.nth(1).waitFor();
  await cards.first().locator('.tag-button', { hasText: tag }).click();
  await p.waitForFunction((t) => document.querySelector('#search-form [name=tag]')?.value === t, tag);
  await keyword.fill(mark);
  await form.locator('[name=type]').selectOption('video');
  await filter();
  await p.waitForFunction(() => document.querySelectorAll('.media-card').length === 1);
  assert.match(await cards.innerText(), /视频专用/);
  assert.equal(await exact.inputValue(), tag);
  assert.equal(await form.locator('[name=gallery_id]').inputValue(), id);
  await p.goBack();
  await cards.nth(1).waitFor();
  await p.goForward();
  await p.waitForFunction(() => document.querySelectorAll('.media-card').length === 1);
  await cards.locator('[data-action=edit]').click();
  const extra = '补录' + mark;
  await p.locator('#edit-form .tag-draft').fill(extra);
  await save();
  await cards.locator('.tag-more summary').click();
  await cards.locator('.tag-button', { hasText: extra }).click();
  await p.waitForFunction((t) => document.querySelector('#search-form [name=tag]')?.value === t, extra);
  await cards.locator('[data-action=edit]').click();
  await p.locator('#edit-form .tag-chip', { hasText: extra }).locator('.tag-remove').click();
  await save();
  await p.getByText('没有符合筛选的素材', { exact: true }).waitFor();
  await exact.fill(tag);
  await filter();
  await cards.first().waitFor();
  assert.equal(await cards.locator('.tag-button', { hasText: extra }).count(), 0);
  console.log(
    'PASS Dashboard gallery description + tag, photo/video filters, history, draft save, overflow tag, removal and empty recovery',
  );
} finally {
  await b.close();
}
