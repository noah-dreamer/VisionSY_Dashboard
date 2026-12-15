/** Guest-only, read-only Chromium regression for edition motion and library density. */
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const origin = 'http://127.0.0.1:18080';
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const errors = [], downloads = [], downloadRequests = [], foreignRequests = [];
function watch(page, label) {
  page.on('pageerror', error => errors.push(`${label}: ${error.message}`));
  page.on('download', download => downloads.push(download.suggestedFilename()));
  page.on('request', request => {
    const url = new URL(request.url());
    if (!/^https?:$/.test(url.protocol)) return;
    if (url.origin !== origin) foreignRequests.push(url.origin + url.pathname);
    if (/\/download(?:\/|$)/i.test(url.pathname)) downloadRequests.push(url.pathname);
  });
}
const checkOverflow = async (page, label) => assert.ok(
  await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${label}: horizontal overflow`);
async function checkPressed(page, expected, label) {
  await page.waitForFunction(d => document.querySelector(`.library-density button[data-density="${d}"]`)?.getAttribute('aria-pressed') === 'true', expected);
  const states = await page.locator('.library-density button[data-density]').evaluateAll(buttons => buttons.map(b => [b.dataset.density, b.getAttribute('aria-pressed')]));
  assert.ok(states.every(([d, value]) => value === String(d === expected)), `${label}: aria-pressed ${JSON.stringify(states)}`);
}
async function firstCardWidth(page) {
  const read = () => page.locator('article').first().evaluate(node => node.getBoundingClientRect().width);
  let previous = -1, width = await read();
  for (let i = 0; i < 30 && Math.abs(width - previous) >= 0.5; i += 1) {
    previous = width;
    await page.waitForTimeout(40);
    width = await read();
  }
  return width;
}
async function probeGridMotion(page, action) {
  await page.evaluate(() => {
    const id = window.__gridProbe = (window.__gridProbe || 0) + 1, until = performance.now() + 800;
    window.__gridMotions = [];
    const moving = ['transform', 'translate', 'scale', 'top', 'left', 'right', 'bottom', 'inset', 'width', 'height', 'margin', 'marginLeft', 'marginTop', 'gridTemplateColumns', 'gridTemplateRows'];
    const tick = () => {
      const grid = document.querySelector('article')?.parentElement;
      const animations = new Set([...document.getAnimations(), ...document.documentElement.getAnimations({ subtree: true })]);
      for (const animation of animations) {
        const timing = animation.effect?.getTiming?.(), target = animation.effect?.target, pseudo = animation.effect?.pseudoElement || '';
        if (!(Number(timing?.duration) > 5) || animation.playState === 'finished') continue;
        const related = pseudo.includes('view-transition') || target === document.documentElement || target === document.body ||
          (target instanceof Element && Boolean(grid) && (target === grid || grid.contains(target) || target.contains(grid)));
        if (!related) continue;
        const frames = animation.effect?.getKeyframes?.() || [];
        if (moving.includes(animation.transitionProperty) || frames.some(frame => moving.some(key => frame[key] != null && !['none', 'auto', 'normal'].includes(frame[key]))))
          window.__gridMotions.push(animation.animationName || animation.transitionProperty || pseudo || 'animation');
      }
      if (performance.now() < until && window.__gridProbe === id) requestAnimationFrame(tick);
    };
    tick();
  });
  await action(); await page.waitForTimeout(260);
  return page.evaluate(() => window.__gridMotions);
}
async function clickDensity(page, name, reduced, label) {
  const button = page.locator(`.library-density button[data-density="${name}"]`);
  if (!reduced) await button.click();
  else assert.deepEqual(await probeGridMotion(page, () => button.click()), [], `${label}: reduced-motion grid movement on ${name}`);
  await checkPressed(page, name, label);
}
try {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const reduced = reducedMotion === 'reduce';
    for (const viewport of [{ width: 1382, height: 860 }, { width: 390, height: 844 }]) {
      const label = `${viewport.width}x${viewport.height}/${reducedMotion}`;
      const context = await browser.newContext({ viewport, reducedMotion, acceptDownloads: true });
      await context.addInitScript(() => {
        window.__editionStarts = []; document.addEventListener('animationstart', event => {
          if (!event.animationName.startsWith('edition-')) return;
          const style = event.pseudoElement ? getComputedStyle(event.target, event.pseudoElement) : getComputedStyle(event.target);
          const duration = Math.max(...style.animationDuration.split(',').map(v => v.trim().endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000));
          if (duration > 5) window.__editionStarts.push({ name: event.animationName, duration });
        }, true);
      });
      const page = await context.newPage(); watch(page, label);
      try {
        await page.goto(origin + '/', { waitUntil: 'load' });
        const home = new URL(page.url()); assert.equal(home.origin + home.pathname, origin + '/', `${label}: guest home`);
        const links = page.locator('main .edition-index-link');
        await links.first().waitFor();
        assert.ok(await links.count() >= 3, `${label}: need three edition index links`);
        const colors = await links.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor));
        assert.equal(new Set(colors).size, 3, `${label}: need three distinct background colors (${colors.join(', ')})`);
        await checkOverflow(page, `${label} home`);
        if (reduced) {
          await page.waitForTimeout(500);
          assert.deepEqual(await page.evaluate(() => window.__editionStarts), [], `${label}: reduced-motion edition animationstarts`);
        } else await page.waitForFunction(() => window.__editionStarts.length > 0, null, { timeout: 5000 });
        const editionStarts = await page.evaluate(() => window.__editionStarts.length);
        const photoLink = page.locator('main .edition-index-link[href*="type=image"]');
        assert.ok(await photoLink.count() > 0, `${label}: missing type=image edition link`);
        await photoLink.first().click();
        await page.waitForURL(url => url.origin === origin && url.pathname === '/media' && url.searchParams.get('type') === 'image');
        await page.waitForFunction(() => document.querySelectorAll('article a[data-media-library-card-link="cover"]').length > 1, null, { timeout: 5000 });
        const cards = await page.locator('article a[data-media-library-card-link="cover"]').count();
        assert.ok(cards > 1, `${label}: expected multiple cover cards, got ${cards}`);
        await checkOverflow(page, `${label} photos`);
        await page.locator('.library-density button[data-density="large"]').waitFor();
        await clickDensity(page, 'medium', reduced, label);
        const mediumWidth = await firstCardWidth(page);
        await clickDensity(page, 'large', reduced, label);
        const largeWidth = await firstCardWidth(page);
        assert.ok(largeWidth > mediumWidth + 1, `${label}: large width ${largeWidth} must exceed medium ${mediumWidth}`);
        await page.reload({ waitUntil: 'load' }); await page.locator('article').first().waitFor();
        await checkPressed(page, 'large', `${label} reload`);
        const reloadWidth = await firstCardWidth(page);
        assert.ok(Math.abs(reloadWidth - largeWidth) <= 2, `${label}: large width lost on reload (${largeWidth} -> ${reloadWidth})`);
        await clickDensity(page, 'medium', reduced, label);
        const restoredWidth = await firstCardWidth(page);
        assert.ok(Math.abs(restoredWidth - mediumWidth) <= 2, `${label}: medium restore failed (${mediumWidth} -> ${restoredWidth})`);
        for (const name of ['large', 'medium', 'large', 'medium']) await clickDensity(page, name, reduced, label);
        const finalWidth = await firstCardWidth(page);
        assert.ok(Math.abs(finalWidth - mediumWidth) <= 2, `${label}: repeated switch restore failed (${mediumWidth} -> ${finalWidth})`);
        await checkOverflow(page, `${label} density`);
        console.log(`PASS ${label}: colors=${new Set(colors).size} editionStarts=${editionStarts} cards=${cards} widths=${mediumWidth}/${largeWidth}/${reloadWidth}/${finalWidth}`);
      } finally { await context.close(); }
    }
  }
  assert.deepEqual(downloadRequests, [], 'No download request may be issued');
  assert.deepEqual(downloads, [], 'No browser download may be triggered');
  assert.deepEqual(foreignRequests, [], 'Only the isolated origin may be read');
  assert.deepEqual(errors, [], 'Browser exceptions');
  console.log('PASS motion/density guest regression at 1382x860 and 390x844 with normal and reduced motion');
} finally { await browser.close(); }
