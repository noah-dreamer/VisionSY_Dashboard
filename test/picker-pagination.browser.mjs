/** Actual isolated gallery creation, paginated named picker and responsive keyboard flow. */
import assert from 'node:assert/strict';
import { rmdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { credentials as c, unlock } from './browser-fixture.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
assert.equal(new URL(c.daemon_url).origin, 'http://127.0.0.1:18080');
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});
const created = [];
let p;
const suffix = Date.now();
async function api(path) {
  return p.evaluate(
    async ({ c, path }) => {
      if (!window.__reader) {
        const { BrowserClient } = await import('/client.js');
        const x = new BrowserClient();
        await x.unlock(c.dashboard_username, c.dashboard_password);
        window.__reader = x;
      }
      const x = window.__reader;
      return x.remote(x.connections().active_id, path);
    },
    { c, path },
  );
}
async function save() {
  await p.locator('#edit-form [type=submit]').click();
  await p.locator('#dialog').waitFor({ state: 'hidden' });
}
try {
  p = await b.newPage();
  await p.goto(c.dashboard_url);
  await unlock(p);
  const source = (await api('sources')).data.find(
    (x) => x.root_path === '/data/visionsy/managed/acceptance-scan',
  );
  assert.ok(source);
  const existing = (await api('galleries')).total;
  for (let i = existing; i < 26; i++) {
    await p.locator('a.nav-link[href="#galleries"]').click();
    await p.getByRole('button', { name: '创建图库', exact: true }).click();
    const f = p.locator('#edit-form');
    const folder = 'picker-' + suffix + '-' + i;
    await f.locator('[name=storage_source_id]').selectOption(String(source.id));
    await f.locator('[name=folder_name]').fill(folder);
    await f.locator('[name=name]').fill(folder);
    await save();
    const g = (await api('galleries?q=' + folder)).data.find((g) => g.relative_path === folder);
    assert.ok(g);
    created.push(g);
  }
  await p.locator('a.nav-link[href="#resources"]').click();
  const combo = p.getByRole('combobox', { name: '图库', exact: true });
  await combo.click();
  const list = p.locator('#search-form [role=listbox]');
  await list.locator('[role=option]').nth(23).waitFor();
  const first = await list.locator('[role=option]').count();
  await p.locator('#search-form [data-picker-more]').click();
  await p.waitForFunction((n) => document.querySelectorAll('#search-form [role=option]').length > n, first);
  assert.ok(await list.isVisible());
  assert.ok(await combo.evaluate((x) => document.activeElement === x));
  await combo.press('ArrowDown');
  await combo.press('Enter');
  assert.ok(await p.locator('#search-form [name=gallery_id]').inputValue());
  console.log(
    'PASS actual gallery picker loads next backend page, keeps popup/focus and selects by keyboard',
  );
  for (const width of [320, 390, 1440]) {
    await p.setViewportSize({ width, height: 900 });
    await combo.click();
    await list.waitFor({ state: 'visible' });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const box = await list.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
    await combo.press('Escape');
  }
  console.log('PASS named picker popup and controls fit 320/390/1440 layouts');
} finally {
  if (p)
    for (const g of created) {
      await p.locator('a.nav-link[href="#galleries"]').click();
      await p.locator('#search-form [name=q]').fill(g.name);
      await p.locator('#search-form [type=submit]').click();
      await p.locator(`[data-action=delete][data-id="${g.id}"]`).click();
      await save();
      await rmdir(
        join(
          process.env.VISIONSY_NATIVE_FIXTURE_ROOT ||
            join(homedir(), 'docker-compose/visionsy-test/media/acceptance-scan'),
          g.relative_path,
        ),
      );
    }
  await b.close();
}
