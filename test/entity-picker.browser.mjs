/** Use the explicit gallery ID printed by library-ux.browser.mjs on an isolated fixture. */
import assert from 'node:assert/strict';
import { credentials as c, unlock } from './browser-fixture.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
assert.equal(new URL(c.daemon_url).origin, 'http://127.0.0.1:18080');
const id = process.env.VISIONSY_QUALITY_GALLERY_ID;
assert.match(id || '', /^[1-9][0-9]*$/);
const headers = { Authorization: 'Bearer ' + c.api_key, Accept: 'application/json' };
async function read(path) {
  const r = await fetch(c.daemon_url + '/api/management/v1/' + path, { headers });
  assert.ok(r.ok);
  return r.json();
}
const g = (await read('galleries/' + id)).data;
assert.match(g.relative_path, /^quality-[0-9]+$/);
assert.ok(g.name.startsWith('质检') && g.media_resources_count >= 2 && !g.cover_media_resource_id);
const resources = (await read('resources?gallery_id=' + g.id)).data;
const image = resources.find((x) => x.type === 'image' && x.has_thumb);
assert.ok(image);
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const errors = [];
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(c.dashboard_url);
  await unlock(p);
  await p.locator('a.nav-link[href="#resources"]').click();
  await p.getByRole('heading', { name: '媒体素材', exact: true }).waitFor();
  const combo = p.getByRole('combobox', { name: '图库', exact: true });
  await combo.fill(g.name);
  const option = p.getByRole('option').filter({ hasText: g.name }).first();
  await option.waitFor();
  await combo.press('ArrowDown');
  await combo.press('Enter');
  assert.equal(await p.locator('[name=gallery_id]').inputValue(), String(g.id));
  await p.locator('#search-form [type=submit]').click();
  await p.locator('.media-card').first().waitFor();
  assert.equal(new URLSearchParams(new URL(p.url()).hash.split('?')[1]).get('gallery_id'), String(g.id));
  console.log('PASS named gallery search + keyboard selection + actual filtered media');
  await p.reload();
  await unlock(p, { connect: false });
  await p.getByRole('heading', { name: '媒体素材', exact: true }).waitFor();
  await p.waitForFunction((name) => document.querySelector('[role=combobox]')?.value === name, g.name);
  assert.ok((await p.locator('.active-filters').innerText()).includes(g.name));
  console.log('PASS deep-link reload resolves selected gallery by name');
  await p.locator('a.nav-link[href="#galleries"]').click();
  await p.locator('#search-form [name=q]').fill(g.name);
  await p.locator('#search-form [type=submit]').click();
  await p.locator(`[data-action=edit][data-id="${g.id}"]`).click();
  const cover = p.getByRole('combobox', { name: '封面素材', exact: true });
  await cover.fill(image.title);
  await p.getByRole('option').filter({ hasText: image.title }).first().click();
  assert.equal(await p.locator('[name=cover_media_resource_id]').inputValue(), String(image.id));
  await p.locator('#edit-form [type=submit]').click();
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  assert.equal((await read('galleries/' + g.id)).data.cover_media_resource_id, image.id);
  const native = await b.newPage();
  await native.goto(c.daemon_url + '/media/galleries?q=' + encodeURIComponent(g.name));
  const card = native
    .locator('article')
    .filter({ has: native.getByRole('link', { name: g.name, exact: true }) });
  await card.locator('img').evaluate((img) => img.decode());
  console.log('PASS named cover choice saved through form and guest gallery renders actual cover');
  await native.close();
  await p.locator(`[data-action=edit][data-id="${g.id}"]`).click();
  await p.getByRole('combobox', { name: '封面素材', exact: true }).click();
  await p.getByRole('combobox', { name: '封面素材', exact: true }).press('Escape');
  assert.ok(await p.locator('#dialog').isVisible());
  await p.locator('[data-entity="cover"] [data-picker-clear]').click();
  await p.locator('#edit-form [type=submit]').click();
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  assert.equal((await read('galleries/' + g.id)).data.cover_media_resource_id, null);
  console.log('PASS picker Escape keeps editor open, explicit clear removes cover');
  // An actual browser network interruption, followed by real API recovery.
  await p.locator('a.nav-link[href="#resources"]').click();
  await p.getByRole('heading', { name: '媒体素材', exact: true }).waitFor();
  await p.context().setOffline(true);
  await p.getByRole('combobox', { name: '图库', exact: true }).fill('质检');
  await p.locator('#search-form [data-picker-retry]').waitFor({ state: 'visible' });
  await p.context().setOffline(false);
  await p.locator('#search-form [data-picker-retry]').click();
  await p.locator('#search-form [role=listbox] [role=option]').first().waitFor();
  console.log('PASS actual browser offline error + retry recovery to real gallery results');
  await p.getByRole('combobox', { name: '图库', exact: true }).press('Escape');
  await p.locator('a.nav-link[href="#galleries"]').click();
  await p.locator('#search-form [name=q]').fill(g.name);
  await p.locator('#search-form [type=submit]').click();
  await p.locator(`[data-action=edit][data-id="${g.id}"]`).click();
  const next = g.name + ' 新名称';
  await p.locator('#edit-form [name=name]').fill(next);
  await p.locator('#edit-form [type=submit]').click();
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  await p.evaluate((id) => (location.hash = 'resources?gallery_id=' + id), g.id);
  await p.getByRole('heading', { name: '媒体素材', exact: true }).waitFor();
  await p.waitForFunction((name) => document.querySelector('[role=combobox]')?.value === name, next, {
    timeout: 5000,
  });
  console.log('PASS renamed gallery remains consistent in cached filter and picker');
  await p.locator('a.nav-link[href="#galleries"]').click();
  await p.locator('#search-form [name=q]').fill(next);
  await p.locator('#search-form [type=submit]').click();
  await p.locator(`[data-action=edit][data-id="${g.id}"]`).click();
  await p.locator('#edit-form [name=name]').fill(g.name);
  await p.locator('#edit-form [type=submit]').click();
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
