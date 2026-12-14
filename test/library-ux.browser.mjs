/** Isolated UI regression; creates only synthetic fixtures on the owned automated Daemon :18080. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
import { credentials as c, unlock } from './browser-fixture.mjs';
import { nativeLogin } from './native-fixture.mjs';
assert.equal(new URL(c.daemon_url).origin, 'http://127.0.0.1:18080');
const stamp = Date.now(),
  mark = '质检' + stamp,
  tag = '校园标签' + stamp,
  folder = 'quality-' + stamp;
const evidence = process.env.VISIONSY_QUALITY_OUTPUT || join(tmpdir(), 'visionsy-library-ux-' + stamp);
mkdirSync(evidence, { recursive: true });
const imageFile = join(evidence, 'library-ux.png'),
  videoFile = join(evidence, 'library-ux.mp4');
for (const args of [
  [
    '-f',
    'lavfi',
    '-i',
    'color=c=0x' + (stamp % 16777216).toString(16).padStart(6, '0') + ':s=960x640',
    '-frames:v',
    '1',
    '-threads',
    '1',
    imageFile,
  ],
  [
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=10',
    '-t',
    '1',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-metadata',
    'comment=' + stamp,
    videoFile,
  ],
])
  assert.equal(spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]).status, 0);
const headers = { Authorization: 'Bearer ' + c.api_key, Accept: 'application/json' };
async function read(path) {
  const r = await fetch(c.daemon_url + '/api/management/v1/' + path, { headers });
  assert.ok(r.ok);
  return r.json();
}
const b = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const errors = [];
async function openTagFilter(page) {
  const details = page.locator('details[data-tag-filter]');
  if ((await details.count()) && !(await details.getAttribute('open'))) {
    if (await details.evaluate((el) => !el.open)) await details.locator('summary').click();
  }
}
async function tagEdit(root, values) {
  const draft = root.locator('.tag-draft');
  if (await draft.count()) {
    while (await root.locator('.tag-remove').count()) await root.locator('.tag-remove').last().click();
    await draft.fill(values.join('，'));
    await draft.press('Enter');
  } else await root.locator('[name=tags]').fill(values.join('，'));
}
try {
  const dash = await b.newPage({ reducedMotion: 'reduce' });
  dash.on('pageerror', (e) => errors.push(e.message));
  await dash.goto(c.dashboard_url);
  await unlock(dash);
  const source = (await read('sources')).data.find(
    (s) => s.root_path === '/data/visionsy/managed/acceptance-scan',
  );
  assert.ok(source);
  await dash.locator('a.nav-link[href="#galleries"]').click();
  await dash.getByRole('button', { name: '创建图库', exact: true }).click();
  const form = dash.locator('#edit-form');
  await form.locator('[name=storage_source_id]').selectOption(String(source.id));
  await form.locator('[name=folder_name]').fill(folder);
  await form.locator('[name=name]').fill(mark + ' 图库');
  await form.locator('[name=description]').fill(mark + ' 独有说明');
  await tagEdit(form, [tag, '图库专用']);
  await form.locator('button[type=submit]').click();
  await dash.locator('#dialog').waitFor({ state: 'hidden' });
  const gallery = (await read('galleries?q=' + encodeURIComponent(mark))).data.find(
    (x) => x.relative_path === folder,
  );
  assert.ok(gallery);
  console.log('PASS real Dashboard gallery form created metadata/tags');
  const p = await b.newPage({ reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(c.daemon_url);
  await nativeLogin(p, c.daemon_admin_email, c.daemon_admin_password);
  await p.waitForURL((u) => !u.pathname.startsWith('/login'));
  const ids = [];
  for (const [kind, file] of [
    ['图片', 'library-ux.png'],
    ['视频', 'library-ux.mp4'],
  ]) {
    await p.goto(c.daemon_url + '/media/upload');
    for (const [name, id] of [
      ['storage_source_id', source.id],
      ['gallery_id', gallery.id],
    ]) {
      const field = p.locator('.enhanced-select').filter({ has: p.locator('select[name=' + name + ']') });
      const index = await field.locator('option[value="' + id + '"]').evaluate((x) => x.index);
      await field.locator('.enhanced-select-trigger').click();
      await field.locator('[data-option-index="' + index + '"]').click();
      assert.equal(await field.locator('select').inputValue(), String(id));
    }
    await p.locator('[name=file]').setInputFiles(file.endsWith('.png') ? imageFile : videoFile);
    await p.locator('[name=title]').fill(mark + ' ' + kind);
    await tagEdit(p.locator('form').filter({ has: p.locator('[name=file]') }), [tag, '0', kind + '专用']);
    // A long pending draft wraps the chip row. One click must still submit.
    const pending = kind + '待确认' + stamp;
    await p.locator('.tag-draft').fill(pending);
    await p.getByRole('button', { name: '上传到图库', exact: true }).click();
    await p
      .waitForURL((u) => /^\/media\/\d+$/.test(u.pathname), { timeout: 30000 })
      .catch(async (error) => {
        console.log(
          'UPLOAD FAILED',
          await p.locator('.form-error,[role=alert]').allTextContents(),
          'JSERRORS',
          errors,
          'URL',
          new URL(p.url()).pathname,
        );
        if (new URL(p.url()).pathname === '/media/upload')
          await p.screenshot({ path: join(evidence, 'upload-failure.png'), fullPage: true });
        throw error;
      });
    ids.push(Number(new URL(p.url()).pathname.split('/').pop()));
    for (let i = 0; i < 60; i++) {
      if (await p.locator('img[src*="/preview"]').count()) break;
      await p.waitForTimeout(500);
      await p.reload();
    }
    const preview = p.locator('img[src*="/preview"]').first();
    await preview.waitFor();
    await preview.evaluate((img) => img.decode());
    assert.ok(await preview.evaluate((img) => img.naturalWidth > 0));
    await p.getByRole('link', { name: '素材标签：' + tag + '，按此标签精确筛选', exact: true }).waitFor();
    await p.getByRole('link', { name: '素材标签：0，按此标签精确筛选', exact: true }).waitFor();
    const stored = (await read('resources/' + ids.at(-1))).data;
    assert.deepEqual(stored.tags, [tag, '0', kind + '专用', pending]);
    console.log('PASS native ' + kind + ' upload + real async preview + visible tags');
  }
  await p.goto(c.daemon_url + '/media?view=photos');
  await p.locator('[name=q]').fill(mark);
  await openTagFilter(p);
  await p.locator('[name=tag]').fill(tag);
  await p.locator('[name=type]').selectOption('video');
  await p.getByRole('button', { name: '搜索', exact: true }).click();
  assert.equal(await p.locator('article[aria-labelledby^="resource-card-title-"]').count(), 1);
  await p.getByRole('link', { name: mark + ' 视频', exact: true }).waitFor();
  await p.reload();
  assert.equal(await p.locator('[name=tag]').inputValue(), tag);
  assert.equal(await p.locator('[name=type]').inputValue(), 'video');
  console.log('PASS native keyword + exact tag + video AND filters and refresh persistence');
  await p.getByRole('link', { name: '移除筛选：类型 视频', exact: true }).click();
  assert.equal(await p.locator('article[aria-labelledby^="resource-card-title-"]').count(), 2);
  await p.goBack();
  assert.equal(await p.locator('article[aria-labelledby^="resource-card-title-"]').count(), 1);
  for (const route of ['/media?view=galleries', '/media/galleries']) {
    await p.goto(c.daemon_url + route);
    await p.locator('[name=q]').fill(mark + ' 独有说明');
    await openTagFilter(p);
    await p.locator('[name=tag]').fill(tag);
    await p.getByRole('button', { name: '搜索', exact: true }).click();
    assert.equal(await p.locator('article[aria-labelledby^="gallery-card-title-"]').count(), 1);
    await p.getByRole('link', { name: mark + ' 图库', exact: true }).waitFor();
  }
  console.log('PASS both native gallery entries search description + exact gallery tags');
  await p.goto(c.daemon_url + '/media/galleries/' + gallery.id);
  await p
    .getByRole('link', { name: '素材标签：' + tag + '，按此标签精确筛选', exact: true })
    .first()
    .click();
  assert.equal(new URL(p.url()).pathname, '/media/galleries/' + gallery.id);
  assert.equal(await p.locator('article[aria-labelledby^="resource-card-title-"]').count(), 2);
  console.log('PASS in-gallery tag navigation retains gallery scope');
  await p.locator('[name=q]').fill(mark + ' no matches');
  await p.getByRole('button', { name: '搜索', exact: true }).click();
  await p.getByText('本图库没有符合条件的素材', { exact: true }).waitFor();
  await p.getByRole('link', { name: '清除全部筛选', exact: true }).first().click();
  assert.equal(await p.locator('article[aria-labelledby^="resource-card-title-"]').count(), 2);
  console.log('PASS empty result feedback and reset recovery');
  for (const width of [320, 390, 1440]) {
    await p.setViewportSize({ width, height: 900 });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await p.screenshot({ path: join(evidence, 'library-ux-' + width + '.png'), fullPage: true });
  }
  assert.deepEqual(errors, []);
  console.log('PASS native 320/390/1440 layout and no page errors');
  console.log(
    'FIXTURE gallery',
    gallery.id,
    'media',
    ids.join(','),
    'kept only in automated18080 environment',
  );
} finally {
  await b.close();
}
