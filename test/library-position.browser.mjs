const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
import assert from 'node:assert/strict';
const gallery = Number(process.env.VISIONSY_QUALITY_GALLERY_ID);
assert.ok(gallery > 0);
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
try {
  for (const width of [390, 1440]) {
    const p = await b.newPage({ viewport: { width, height: 750 } });
    p.on('pageerror', (e) => console.error(e.message));
    for (const path of [
      '/media?view=photos&type=image',
      '/media?view=photos&page=2',
      ...(width === 390 ? ['/media/galleries/' + gallery] : []),
    ]) {
      await p.goto('http://127.0.0.1:18080' + path);
      const links = p.locator('article a[data-media-library-card-link="cover"]');
      const count = await links.count();
      assert.ok(count > 0, 'A populated photo library with two pages is required');
      const href = await links.nth(Math.floor(count * 0.64)).getAttribute('href');
      const link = p.locator('a[data-media-library-card-link="cover"][href="' + href + '"]');
      await link.evaluate((a) => a.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await p.waitForTimeout(350);
      const start = await p.evaluate(() => scrollY),
        y0 = (await link.boundingBox()).y;
      await link.click();
      await p.locator('[data-media-library-back]').waitFor({ timeout: 4000 });
      let body = await p.locator('main').innerText();
      assert.doesNotMatch(body, /ExifToolVersion|FilePermissions/);
      if (width === 390) await p.reload();
      await p.locator('[data-media-library-back]').click();
      await p.waitForURL('**' + path, { timeout: 5000 });
      await p.waitForTimeout(1200);
      const end = await p.evaluate(() => scrollY),
        y1 = (await link.boundingBox()).y;
      console.log(
        width,
        path,
        count,
        start,
        end,
        Math.round(y1 - y0),
        await p.evaluate(() => document.activeElement.tagName),
      );
      assert.ok(start > 0 && Math.abs(y1 - y0) <= 5);
      assert.ok(await link.evaluate((a) => a === document.activeElement));
    }
    await p.close();
  }
} finally {
  await b.close();
}
