/** Read-only public-site check against the isolated local daemon on :18080.
 * Real native login via the existing fixtures; no mocked routes and no writes.
 */
import assert from 'node:assert/strict';
import { credentials as c } from './browser-fixture.mjs';
import { nativeLogin } from './native-fixture.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const origin = new URL(c.daemon_url).origin;
assert.equal(origin, 'http://127.0.0.1:18080');
const resourceId = Number(process.env.VISIONSY_QUALITY_RESOURCE_ID);
assert.ok(Number.isSafeInteger(resourceId) && resourceId > 0, 'VISIONSY_QUALITY_RESOURCE_ID must identify a previewable image');

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
// The isolated daemon embeds one fixed local activation probe. This exact
// origin is the only additional origin the browser may read.
const activationOrigin = 'http://127.0.0.1:18099';
const allowedOrigins = new Set([origin, activationOrigin]);
const locationOnly = value => {
  try {
    const url = new URL(value);
    return url.origin + url.pathname;
  } catch {
    return String(value);
  }
};
const sanitizeError = message => String(message).replace(/https?:\/\/[^\s"'<>`]+/g, locationOnly);
const errors = [], downloads = [], downloadRequests = [], foreignRequests = [];
function watch(page) {
  page.on('pageerror', error => errors.push(sanitizeError(error.message)));
  page.on('download', download => downloads.push(download.suggestedFilename()));
  page.on('request', request => {
    const url = new URL(request.url());
    if (!/^https?:$/.test(url.protocol)) return;
    if (!allowedOrigins.has(url.origin)) foreignRequests.push(locationOnly(url.href));
    if (/\/download(?:\/|$)/i.test(url.pathname)) downloadRequests.push(locationOnly(url.href));
  });
}
async function signIn(page) {
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await nativeLogin(page, c.daemon_admin_email, c.daemon_admin_password);
  await page.waitForURL(url => url.origin === origin && !url.pathname.startsWith('/login'));
}
async function checkChrome(page, label) {
  const header = page.locator('.vs-top').first();
  await header.waitFor();
  assert.ok(await header.isVisible(), `${label}: liquid-glass header is missing`);
  const footer = page.locator('footer').first();
  await footer.waitFor();
  const logos = header.locator('img');
  assert.equal(await logos.count(), 2, `${label}: navigation must keep both logos`);
  for (let i = 0; i < 2; i += 1) {
    const logo = logos.nth(i);
    assert.ok(await logo.isVisible(), `${label}: navigation logo ${i + 1} is not visible`);
    assert.ok(((await logo.getAttribute('src')) || '').trim(), `${label}: navigation logo ${i + 1} has no source`);
    await logo.scrollIntoViewIfNeeded();
    await logo.evaluate(async image => {
      await Promise.race([
        image.decode().catch(() => {}),
        new Promise(resolve => setTimeout(resolve, 2000)),
      ]);
      const deadline = Date.now() + 5000;
      while (image.naturalWidth === 0 && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    });
    assert.ok(await logo.evaluate(image => image.naturalWidth > 0), `${label}: navigation logo ${i + 1} did not load`);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${label}: horizontal overflow`);
}
try {
  const desktop = await browser.newPage({ viewport: { width: 1382, height: 860 }, reducedMotion: 'reduce', acceptDownloads: true });
  // The mobile pass is a fresh, signed-out context: no repeated login and no
  // shared storage with the authenticated desktop session.
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', acceptDownloads: true });
  const mobile = await mobileContext.newPage();
  for (const page of [desktop, mobile]) watch(page);
  await signIn(desktop);
  await desktop.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await checkChrome(desktop, 'desktop home');

  const term = '校运会';
  assert.equal(await desktop.locator('main input[name=q]').count(), 0);
  await desktop.locator('.cinema video.live').waitFor();
  await desktop.locator('[data-next]').click();
  assert.equal(await desktop.locator('.cinema video').nth(1).evaluate(v=>v.classList.contains('live')),true);
  await desktop.locator('.vs-tabs a').nth(1).click();
  const assetSearch = desktop.locator('main input[name=q]').first();
  await assetSearch.waitFor();
  await Promise.all([
    desktop.waitForURL(url => url.origin === origin && url.pathname === '/media' && url.searchParams.get('view') === 'photos' && url.searchParams.get('q') === term),
    assetSearch.fill(term).then(() => assetSearch.press('Enter')),
  ]);
  assert.equal(new URL(desktop.url()).pathname, '/media');

  await desktop.evaluate(() => document.activeElement?.blur());
  await desktop.keyboard.press('/');
  const librarySearch = desktop.locator('[data-library-search-input]').first();
  await librarySearch.waitFor();
  await desktop.waitForFunction(() => document.activeElement?.matches?.('[data-library-search-input]'));
  assert.ok(await librarySearch.evaluate(element => element === document.activeElement), 'Slash must focus the library search input');

  await desktop.goto(origin + '/media/' + resourceId, { waitUntil: 'domcontentloaded' });
  const preview = desktop.locator('[data-library-preview-image]').first();
  await preview.waitFor();
  if (await preview.evaluate(element => element.tagName === 'IMG')) await preview.evaluate(image => image.decode());
  const trigger = desktop.locator('[data-lightbox-open]').first();
  await trigger.click();
  const lightbox = desktop.locator('dialog#media-lightbox');
  await lightbox.waitFor({ state: 'visible' });
  assert.ok(await lightbox.evaluate(dialog => dialog.open), 'Lightbox dialog must open');
  // A native dialog removes `open` before dispatching `close` asynchronously.
  // The page moves the preview back from the dialog in its close handler, so
  // register the close wait before Escape, then wait for the image to land
  // back inside the library stage before asserting that it is visible.
  await lightbox.evaluate(dialog => {
    window.__lightboxCloseWaiter = new Promise(resolve => {
      if (!dialog.open) return resolve();
      dialog.addEventListener('close', () => resolve(), { once: true });
    });
  });
  await desktop.keyboard.press('Escape');
  await lightbox.waitFor({ state: 'hidden' });
  await desktop.evaluate(() => window.__lightboxCloseWaiter);
  assert.equal(await lightbox.evaluate(dialog => dialog.open), false);
  await desktop.locator('.library-stage__frame [data-library-preview-image]').first()
    .waitFor({ state: 'visible', timeout: 5000 });
  assert.ok(await preview.isVisible(), 'Escape must restore the library preview image');
  await desktop.waitForFunction(() => {
    const active = document.activeElement;
    return Boolean(active && !active.closest('dialog') && (active.closest('[data-lightbox-open]') || active.closest('[data-library-preview-image]')));
  });

  await mobile.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  assert.equal(new URL(mobile.url()).pathname, '/', 'mobile guest must land on the public home');
  await checkChrome(mobile, 'mobile guest home');
  const guestSignIn = mobile.locator('a[href*="/login"], a[href*="/register"]').first();
  assert.ok(await guestSignIn.count(), 'mobile guest home must expose a sign-in entry');
  assert.equal(await mobile.locator('a[href*="/logout"], [data-action="logout"]').count(), 0, 'mobile guest view must not expose sign-out');

  assert.deepEqual(downloadRequests, [], 'No download request may be issued');
  assert.deepEqual(downloads, [], 'No browser download may be triggered');
  assert.deepEqual(foreignRequests, [], 'Only the isolated origin and the fixed local activation service may be read');
  assert.deepEqual(errors, [], 'Browser exceptions');
  console.log('PASS desktop/mobile liquid-glass header and two navigation logos render from real data');
  console.log('PASS desktop sign-in and features; independent mobile guest view; zero downloads or foreign reads');
} finally {
  await browser.close();
}
