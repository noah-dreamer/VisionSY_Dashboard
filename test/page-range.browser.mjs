/** Expired page links must recover without dropping the actual filters. */
import assert from 'node:assert/strict';
import { credentials as c, unlock } from './browser-fixture.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
assert.equal(new URL(c.daemon_url).origin, 'http://127.0.0.1:18080');
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});
try {
  const p = await b.newPage();
  await p.goto(c.dashboard_url);
  await unlock(p);
  await p.evaluate(() => (location.hash = 'resources?page=9999'));
  await p.getByRole('heading', { name: '媒体素材', exact: true }).waitFor();
  await p.waitForFunction(
    () => !location.hash.includes('9999') && document.querySelector('.pager')?.textContent.includes('共'),
  );
  assert.ok(
    !(await p
      .locator('.pager')
      .innerText()
      .then((x) => x.includes('9999'))),
  );
  console.log('PASS Dashboard actual page9999 canonicalizes to last page');
  await p.evaluate(() => (location.hash = 'galleries?q=quality-empty-range-none&page=9999'));
  await p.getByRole('heading', { name: '图库管理', exact: true }).waitFor();
  await p.waitForFunction(() => !location.hash.includes('9999'));
  await p.getByText('没有符合筛选的图库', { exact: true }).waitFor();
  assert.ok(p.url().includes('q=quality-empty-range-none'));
  console.log('PASS Dashboard empty filtered page clamps once and preserves query');
  await p.goto(
    c.daemon_url + '/media?view=photos&q=quality-empty-range-none&type=video&tag=tag-none&page=9999',
  );
  assert.equal(new URL(p.url()).searchParams.get('page'), '1');
  assert.equal(new URL(p.url()).searchParams.get('type'), 'video');
  assert.equal(new URL(p.url()).searchParams.get('tag'), 'tag-none');
  await p.getByText('没有符合条件的素材', { exact: true }).waitFor();
  console.log('PASS native page correction preserves keyword/type/tag and recovery controls');
} finally {
  await b.close();
}
