const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
import { credentials as c } from './browser-fixture.mjs';
import assert from 'node:assert/strict';
assert.equal(c.daemon_url, 'http://127.0.0.1:18080');
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
try {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 820 } });
  const p = await ctx.newPage(),
    errors = [];
  p.setDefaultTimeout(7500);
  p.on('request', (r) => {
    let u = new URL(r.url());
    if (
      (u.origin === new URL(c.dashboard_url).origin && u.pathname.startsWith('/api/')) ||
      u.href.includes(c.api_key)
    )
      errors.push('wrong endpoint');
  });
  p.on('pageerror', (e) => {
    console.log(e.message);
    errors.push('js');
  });
  await p.goto(c.dashboard_url);
  const f = p.locator('#connect-form');
  await f.waitFor();
  await f.locator('[name=url]').fill(c.daemon_url);
  const k = f.locator('[name=token]');
  {
    await k.fill('vsy_000000000000.' + '0'.repeat(64));
    await p.locator('#test-connection').click();
    await p.locator('#connect-status.error').waitFor();
    console.log('wrong key handled');
  }
  await k.fill(c.api_key);
  await p.locator('#test-connection').click();
  await p
    .locator('#connect-status.ok')
    .waitFor()
    .catch(async (e) => {
      console.log(await p.locator('#connect-status').innerText());
      throw e;
    });
  assert.ok(
    await p.evaluate(
      () =>
        !localStorage.getItem('visionsy.direct.remembered.v1') &&
        !sessionStorage.getItem('visionsy.direct.session.v1'),
    ),
  );
  await f.locator('[name=remember]').check();
  await f.locator('[type=submit]').click();
  await p
    .getByRole('heading', { name: '工作空间总览', exact: true })
    .waitFor()
    .catch(async (e) => {
      console.log((await p.locator('body').innerText()).slice(-218));
      throw e;
    });
  await p.reload();
  await p.locator('.layout').waitFor();
  await p.locator('a.nav-link[href="#galleries"]').click();
  await p.locator('[data-action=manage-cover]').first().waitFor();
  await p
    .locator('.gallery-cover img')
    .first()
    .evaluate((i) => i.decode());
  console.log('PASS direct, refresh, gallery covers');
  await p.locator('[data-action=disconnect]').click();
  await f.waitFor();
  await p.locator('[data-action=use-saved]').first().click();
  await p.locator('.layout').waitFor();
  await p.locator('[data-action=disconnect]').click();
  await f.waitFor();
  await p.locator('[data-action=forget-saved-one]').first().click();
  await p.waitForFunction(() => !document.querySelector('[data-action=use-saved]'));
  assert.ok(
    await p.evaluate(
      () =>
        !localStorage.getItem('visionsy.direct.remembered.v1') &&
        !sessionStorage.getItem('visionsy.direct.session.v1'),
    ),
  );
  assert.deepEqual(errors, []);
  console.log('PASS saved reconnect, disconnect, forget; no panel API');
} finally {
  await b.close();
}
