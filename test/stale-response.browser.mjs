/** Delay and release an actual backend response; no fabricated business response. */
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
import { credentials as c, unlock } from './browser-fixture.mjs';
assert.equal(new URL(c.daemon_url).origin, 'http://127.0.0.1:18080');
const b = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});
let release;
const held = new Promise((r) => (release = r));
let observed;
const seen = new Promise((r) => (observed = r));
try {
  const p = await b.newPage();
  await p.goto(c.dashboard_url);
  await unlock(p);
  await p.route('**/api/management/v1/users?*', async (route) => {
    const response = await route.fetch();
    observed();
    await held;
    await route.fulfill({ response });
  });
  await p.locator('a.nav-link[href="#users"]').click();
  await seen;
  await p.locator('a.nav-link[href="#galleries"]').click();
  await p.getByRole('heading', { name: '图库管理', exact: true }).waitFor();
  await p.locator('[data-action=edit]').first().waitFor();
  const row = p
    .locator('tr')
    .filter({ has: p.locator('[data-action=edit]') })
    .first();
  const name = await row.locator('strong').first().innerText();
  release();
  await p.waitForTimeout(500);
  await row.locator('[data-action=edit]').click();
  await p.locator('#edit-form').waitFor();
  assert.equal(await p.locator('#edit-form [name=name]').inputValue(), name);
  console.log('PASS delayed actual users response does not replace gallery edit state');
} finally {
  release?.();
  await b.close();
}
