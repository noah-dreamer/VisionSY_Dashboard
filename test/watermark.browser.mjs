/** Four-corner regression. Writes only synthetic uploads to an isolated quality gallery. */
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { credentials as c } from './browser-fixture.mjs';
import { nativeLogin } from './native-fixture.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const C = fs.mkdtempSync(join(tmpdir(), 'visionsy-watermark-')),
  u = c.daemon_url,
  stamp = String(Date.now());
console.log('Local evidence:', C);
assert.equal(u, 'http://127.0.0.1:18080');
async function api(path) {
  let r = await fetch(u + '/api/management/v1/' + path, {
    headers: { Authorization: 'Bearer ' + c.api_key },
  });
  assert.ok(r.ok);
  return r.json();
}
const gallery = Number(process.env.VISIONSY_QUALITY_GALLERY_ID);
assert.ok(gallery > 0);
let g = (await api('galleries/' + gallery)).data;
assert.ok(g.name.startsWith('质检'));
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 920 }, reducedMotion: 'reduce' });
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(u);
  await nativeLogin(p, c.daemon_admin_email, c.daemon_admin_password);
  await p.waitForURL((s) => !s.pathname.startsWith('/login'));
  let n = 0;
  for (const corner of ['top-left', 'top-right', 'bottom-left', 'bottom-right']) {
    const f = C + '/original' + n + '.png',
      size = ['2048x1152', '800x1200', '640x480', '1280x720'][n];
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x' +
        (n === 2 ? 'fafafa' : n === 1 ? '101010' : (0x204060 + (Date.now() % 5000000)).toString(16)) +
        ':s=' +
        size,
      '-frames:v',
      '1',
      '-threads',
      '1',
      f,
    ]);
    fs.appendFileSync(f, stamp);
    await p.goto(u + '/media/upload');
    for (const [name, id] of [
      ['storage_source_id', g.storage_source_id],
      ['gallery_id', g.id],
    ]) {
      let box = p.locator('.enhanced-select').filter({ has: p.locator('select[name=' + name + ']') });
      let i = await box.locator('option[value="' + id + '"]').evaluate((x) => x.index);
      await box.locator('.enhanced-select-trigger').click();
      await box.locator('[data-option-index="' + i + '"]').click();
    }
    await p.locator('[name=file]').setInputFiles(f);
    await p
      .locator('img[src^="blob:"]')
      .first()
      .evaluate((i) => i.decode());
    await p.locator('[name=title]').fill('校运会 · ' + corner + ' ' + stamp);
    for (const [name, value] of Object.entries({
      credit: '摄影社' + stamp.slice(-5),
      venue: '东操场',
      shot_date: '2026-10-08',
    })) {
      const field = p.locator('[name=' + name + ']');
      if (!(await field.isVisible())) await field.locator('xpath=ancestor::details/summary').click();
      await field.fill(value);
    }
    const radio = p.locator('[name=watermark_position][value="' + corner + '"]');
    await p.locator('label').filter({ has: radio }).click();
    assert.ok(await radio.isChecked());
    const text = p.locator('[name=watermark_text]');
    if (n === 0) {
      await text.fill('长'.repeat(21));
      assert.equal((await text.inputValue()).length, 20);
    }
    const label = ['校园摄影社', '静影 · VisionSY', '校园摄影社新闻中心二〇二六年秋季运动会组', ''][n];
    await text.fill(label);
    if (n === 0) await p.screenshot({ path: C + '/upload.png', fullPage: true });
    await p.getByRole('button', { name: '上传到图库', exact: true }).click();
    await p
      .waitForURL((s) => /^\/media\/\d+$/.test(s.pathname))
      .catch(async (e) => {
        console.log(
          'upload error',
          await p
            .locator('main')
            .innerText()
            .then((s) => s.slice(-420)),
        );
        throw e;
      });
    const id = p.url().split('/').at(-1);
    let m;
    for (let i = 0; i < 30; i++) {
      m = (await api('resources/' + id)).data;
      if (m.derivative_status === 'ready' || m.derivative_status === 'failed') break;
      await p.waitForTimeout(550);
    }
    console.log('uploaded', id, m.derivative_status, m.watermark_position, m.credit, m.shot_date);
    assert.equal(m.derivative_status, 'ready');
    assert.equal(m.watermark_position, corner);
    assert.equal(m.watermark_text || '', label);
    assert.equal(m.venue, '东操场');
    await p.reload();
    let img = p.locator('img[src*="/preview"]').first();
    await img.evaluate((i) => i.decode());
    const body = await p.locator('main').innerText();
    console.log(body.slice(0, 182).replaceAll('\n', ' '));
    assert.ok(body.includes(m.credit) && body.includes('东操场'));
    assert.doesNotMatch(
      await p.locator('main').innerHTML(),
      /ExifToolVersion|Directory|FilePermissions|\/data\/visionsy/,
    );
    const pixels = await img.evaluate((i) => {
      let canvas = document.createElement('canvas');
      let w = (canvas.width = i.naturalWidth),
        h = (canvas.height = i.naturalHeight);
      let ctx = canvas.getContext('2d');
      ctx.drawImage(i, 0, 0);
      let data = ctx.getImageData(0, 0, w, h).data,
        mid = 4 * (Math.floor(h / 2) * w + Math.floor(w / 2)),
        x1 = w,
        x2 = 0,
        y1 = h,
        y2 = 0,
        cnt = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let k = 4 * (y * w + x);
          if (Math.abs(data[k] - data[mid]) > 16) {
            cnt++;
            x1 = Math.min(x1, x);
            x2 = Math.max(x2, x);
            y1 = Math.min(y1, y);
            y2 = Math.max(y2, y);
          }
        }
      return { w, h, x1, x2, y1, y2, cnt };
    });
    console.log(corner, pixels);
    assert.ok(pixels.cnt > 60);
    assert.ok(corner.includes('left') ? pixels.x2 < pixels.w * 0.85 : pixels.x1 > pixels.w * 0.15);
    assert.ok(corner.includes('top') ? pixels.y2 < pixels.h * 0.28 : pixels.y1 > pixels.h * 0.72);
    await img.screenshot({ path: C + '/wm-' + n + '.png' });
    if (n === 0) await p.screenshot({ path: C + '/detail.png', fullPage: true });
    for (const variant of ['watermarked', 'original']) {
      const down = p.waitForEvent('download');
      await p.locator('a[href*="/download/' + variant + '"]').click();
      const dl = await down;
      const buf = fs.readFileSync(await dl.path());
      if (variant === 'original') assert.ok(buf.equals(fs.readFileSync(f)));
      else {
        assert.equal(buf[0], 255);
        assert.equal(buf[1], 216);
        fs.writeFileSync(C + '/download-' + n + '.jpg', buf);
      }
    }
    fs.appendFileSync(C + '/newids', id + '\n');
    n++;
  }
  assert.deepEqual(errors, []);
  console.log('PASS four corners + originals + metadata + downloads');
} finally {
  await b.close();
}
