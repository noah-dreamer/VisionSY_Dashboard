/** Edit a synthetic acceptance upload through both product interfaces. */
import { credentials as c, unlock } from './browser-fixture.mjs';
import { nativeLogin } from './native-fixture.mjs';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const id = Number(process.env.VISIONSY_QUALITY_RESOURCE_ID);
assert.equal(c.daemon_url, 'http://127.0.0.1:18080');
const read = async () => {
  const r = await fetch(c.daemon_url + '/api/management/v1/resources/' + id, {
    headers: { Authorization: 'Bearer ' + c.api_key },
  });
  assert.ok(r.ok);
  return (await r.json()).data;
};
const m = await read();
assert.ok(m.title.startsWith('校运会 · ') && m.credit.startsWith('摄影社'));
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
try {
  const d = await b.newPage({ viewport: { width: 1280, height: 800 } }),
    p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.setDefaultTimeout(12000);
  d.setDefaultTimeout(11000);
  await d.goto(c.dashboard_url);
  await unlock(d);
  await d.locator('a.nav-link[href="#resources"]').click();
  for (const q of [m.credit, m.venue, m.shot_date]) {
    await d.locator('#search-form [name=q]').fill(q);
    const r = d.waitForResponse((r) => new URL(r.url()).searchParams.get('q') === q);
    await d.locator('#search-form [type=submit]').click();
    await r;
    await d.locator('[data-action=edit][data-id="' + id + '"]').waitFor();
  }
  await d.locator('[data-action=edit][data-id="' + id + '"]').click();
  const f = d.locator('#edit-form');
  assert.equal(await f.locator('[name=shot_date]').inputValue(), m.shot_date);
  const venue = '体育馆' + Date.now();
  await f.locator('[name=venue]').fill(venue);
  await f.locator('[type=submit]').click();
  await d.locator('#dialog').waitFor({ state: 'hidden' });
  assert.equal((await read()).venue, venue);
  console.log('PASS Dashboard credit/venue/date search and editing');
  await p.goto(c.daemon_url);
  await nativeLogin(p, c.daemon_admin_email, c.daemon_admin_password);
  await p.waitForURL((u) => !u.pathname.startsWith('/login'));
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(c.daemon_url + '/media/' + id);
  await p.getByRole('link', { name: venue, exact: true }).click();
  await p.locator('article').first().waitFor();
  assert.equal(new URL(p.url()).searchParams.get('q'), venue);
  await p
    .locator('article a[href*="/media/' + id + '?"]')
    .first()
    .click();
  await p.getByRole('link', { name: '编辑信息' }).click();
  await p.locator('[name=venue]').fill(m.venue);
  await p.getByRole('button', { name: '保存修改' }).click();
  await p.locator('[data-media-library-back]').waitFor();
  const after = await read();
  for (const key of [
    'venue',
    'credit',
    'shot_date',
    'taken_at',
    'watermark_position',
    'watermark_text',
    'checksum_sha256',
  ])
    assert.equal(after[key], m[key], key);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  console.log('PASS mobile detail link, native edit and preserved original, EXIF and watermark settings');
} finally {
  await b.close();
}
