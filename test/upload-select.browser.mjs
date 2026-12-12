/** Exercise the visible picker, including a real switch between two sources. */
import assert from 'node:assert/strict';
import { credentials as c } from './browser-fixture.mjs';
import { nativeLogin } from './native-fixture.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
assert.equal(new URL(c.daemon_url).origin, 'http://127.0.0.1:18080');
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
try {
  const p = await b.newPage({ reducedMotion: 'reduce' });
  await p.goto(c.daemon_url + '/login');
  await nativeLogin(p, c.daemon_admin_email, c.daemon_admin_password);
  await p.waitForURL('**/dashboard');
  await p.goto(c.daemon_url + '/media/upload');
  const picker = (name) =>
    p.locator('.enhanced-select').filter({ has: p.locator('select[name=' + name + ']') });
  const source = picker('storage_source_id'),
    gallery = picker('gallery_id');
  const trigger = (x) => x.locator('.enhanced-select-trigger');
  await trigger(gallery).waitFor();
  const choices = await p
    .locator('#gallery_id option')
    .evaluateAll((rows) =>
      rows.map((x, index) => ({
        index,
        source: x.dataset.filterValue || x.dataset.source,
        value: x.value,
        name: x.textContent.trim(),
      })),
    );
  const sources = await p
    .locator('#storage_source_id option')
    .evaluateAll((rows) => rows.map((x, index) => ({ index, value: x.value })));
  const valid = sources.filter((s) => s.value && choices.some((g) => g.source === s.value));
  assert.ok(valid.length >= 2, 'Requires two isolated sources with galleries');
  const problems = [];
  for (const width of [390, 320, 768, 1440]) {
    await p.setViewportSize({ width, height: 844 });
    for (const s of valid.slice(0, 2)) {
      await trigger(source).click();
      await source.locator('[data-option-index="' + s.index + '"]').click();
      assert.equal(await p.locator('#storage_source_id').inputValue(), s.value);
      if (
        (await p.locator('#gallery_id').inputValue()) ||
        !(await trigger(gallery).innerText()).includes('请选择')
      )
        problems.push([width, 'stale selection']);
      await trigger(gallery).click();
      const items = gallery.locator('[data-option-index]:visible');
      const indices = await items.evaluateAll((rows) => rows.map((x) => Number(x.dataset.optionIndex)));
      const expected = choices.filter((x) => x.source === s.value).map((x) => x.index);
      if (JSON.stringify(indices.filter((i) => choices[i].value)) !== JSON.stringify(expected))
        problems.push([width, 'offered', indices.length, 'expected non-empty', expected.length]);
      for (const open of [true, false]) {
        if (!open) await gallery.locator('[data-option-index="' + expected[0] + '"]').click();
        const scroll = await p.evaluate(() => document.documentElement.scrollWidth);
        if (scroll > width + 1) problems.push([width, open ? 'open' : 'closed', scroll]);
      }
      assert.equal(await p.locator('#gallery_id').inputValue(), choices[expected[0]].value);
      await trigger(gallery).press('ArrowDown');
      await p.waitForFunction(() => document.activeElement?.matches('.enhanced-select-option'));
      await p.keyboard.press('End');
      const focusVisible = await gallery.locator('.enhanced-select-option:focus').evaluate((el) => {
        const box = el.getBoundingClientRect(),
          list = el.parentElement.getBoundingClientRect();
        return box.bottom <= list.bottom + 1 && box.top >= list.top - 1;
      });
      if (!focusVisible) problems.push([width, 'keyboard focus out of view']);
      await p.keyboard.press('Enter');
      assert.equal(await p.locator('#gallery_id').inputValue(), choices[expected.at(-1)].value);
      await trigger(source).click();
      await source.locator('[data-option-index="' + s.index + '"]').click();
      if ((await p.locator('#gallery_id').inputValue()) !== choices[expected.at(-1)].value)
        problems.push([width, 'same source reset']);
    }
  }
  console.log('Picker issues', JSON.stringify(problems));
  assert.equal(problems.length, 0);
  console.log(
    'PASS visible gallery picker follows source changes and fits 320/390/768/1440, open and closed',
  );
} finally {
  await b.close();
}
