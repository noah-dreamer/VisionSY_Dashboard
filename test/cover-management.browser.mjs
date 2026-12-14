/** Run only with an owned quality gallery containing at least four processed items. */
import assert from 'node:assert/strict';
import { credentials as c, unlock } from './browser-fixture.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const id = Number(process.env.VISIONSY_QUALITY_GALLERY_ID);
assert.equal(c.daemon_url, 'http://127.0.0.1:18080');
async function read(path) {
  const r = await fetch(c.daemon_url + '/api/management/v1/' + path, {
    headers: { Authorization: 'Bearer ' + c.api_key },
  });
  assert.ok(r.ok);
  return (await r.json()).data;
}
const g = await read('galleries/' + id);
assert.ok(g.name.startsWith('质检') && g.cover_mode === 'auto' && g.cover_items.length === 4);
const m = (await read('resources?gallery_id=' + id)).find((i) => i.type === 'video' && i.has_thumb);
assert.ok(m);
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 820 } }),
    guest = await b.newPage({ viewport: { width: 390, height: 820 } });
  p.setDefaultTimeout(9000);
  guest.setDefaultTimeout(9000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  async function visibleCover(count) {
    await guest.goto(c.daemon_url + '/media/galleries?q=' + encodeURIComponent(g.name));
    const imgs = guest.locator('article img');
    assert.equal(await imgs.count(), count);
    for (const i of await imgs.all()) await i.evaluate((e) => e.decode());
    if (count === 1) assert.ok((await imgs.first().getAttribute('src')).endsWith('/' + m.id + '/thumb'));
  }
  await visibleCover(4);
  await p.goto(c.dashboard_url);
  await unlock(p);
  await p.locator('a.nav-link[href="#galleries"]').click();
  await p.locator('#search-form [name=q]').fill(g.name);
  await p.locator('#search-form [type=submit]').click();
  const open = p.locator('[data-action=manage-cover][data-id="' + id + '"]');
  await open.waitFor();
  await p
    .locator('.gallery-cover[data-cover-count="4"] img')
    .first()
    .evaluate((e) => e.decode());
  await open.click();
  const dialog = p.locator('#cover-form');
  await dialog.waitFor().catch(async (e) => {
    console.error(errors, await p.locator('#toast').innerText());
    throw e;
  });
  await dialog.getByRole('combobox').fill(m.title);
  await p.getByRole('option').filter({ hasText: m.title }).first().click();
  await dialog.locator('[type=submit]').click();
  await dialog.waitFor({ state: 'hidden' });
  const saved = await read('galleries/' + id);
  assert.equal(saved.cover_mode, 'manual');
  assert.equal(saved.cover_items[0].id, m.id);
  assert.deepEqual(saved.tags, g.tags);
  assert.equal(saved.description, g.description);
  await visibleCover(1);
  console.log('PASS automatic collage, pick video poster, guest decode, gallery metadata preserved');
  await p.setViewportSize({ width: 320, height: 720 });
  await open.click();
  await dialog.waitFor();
  assert.ok(
    await p.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        document.querySelector('#dialog').scrollWidth <= document.querySelector('#dialog').clientWidth + 1,
    ),
  );
  await p.locator('#cover-auto').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal((await read('galleries/' + id)).cover_mode, 'auto');
  await visibleCover(4);
  assert.deepEqual(errors, []);
  console.log('PASS mobile restore automatic, guest decoded four real thumbnails');
} finally {
  await b.close();
}
