/** Native media actions and permission changes, using explicitly supplied public RAW fixtures. */
import assert from 'node:assert/strict';
import { readFile, unlink, mkdir, mkdtemp, rm, copyFile, appendFile } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { join, basename, isAbsolute } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { credentials, unlock } from './browser-fixture.mjs';
import { nativeLogin, setTags } from './native-fixture.mjs';

assert.equal(new URL(credentials.daemon_url).origin, 'http://127.0.0.1:18080');
const raw = process.env.VISIONSY_RAW_FIXTURE;
const noPreview = process.env.VISIONSY_RAW_NO_PREVIEW_FIXTURE;
assert.ok(raw && noPreview, 'Explicit public RAW fixtures with and without an embedded JPEG are required');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const suffix = Date.now(), email = `resource-${suffix}@example.test`, password = randomUUID();
const owned = new Set(), existing = new Set(), errors = [];
let panel, native, groupId, userId, fixtureTempDir, rawFixtureHash, noPreviewFixtureHash;
async function visual(page, name, locator, size) {
  if (!process.env.VISIONSY_VISUAL_EVIDENCE_DIR) return;
  const dir = process.env.VISIONSY_VISUAL_EVIDENCE_DIR; assert.ok(isAbsolute(dir)); await mkdir(dir, { recursive: true, mode: 0o700 });
  await page.setViewportSize(size); await locator.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(dir, name + '.png') });
}
async function api(path, method = 'GET', data) {
  return panel.evaluate(async ({ credentials, path, method, data }) => {
    if (!window.__acceptanceReader) {
      const { BrowserClient } = await import('/client.js');
      const c = new BrowserClient(); await c.unlock(credentials.dashboard_username, credentials.dashboard_password); window.__acceptanceReader = c;
    }
    const c = window.__acceptanceReader; return c.remote(c.connections().active_id, path, method, data);
  }, { credentials, path, method, data });
}
async function nav(name) { await panel.locator(`a.nav-link[href="#${name}"]`).click(); await panel.waitForTimeout(250); }
async function save() { await panel.locator('#edit-form button[type=submit]').click(); await panel.locator('#dialog').waitFor({ state: 'hidden' }); }
async function upload(file, title, source, gallery) {
  await native.goto(credentials.daemon_url + '/media/upload');
  await native.locator('[name=storage_source_id]').selectOption(String(source.id));
  await native.locator('[name=gallery_id]').selectOption(String(gallery.id));
  await native.locator('[name=file]').setInputFiles(file); await native.locator('[name=title]').fill(title);
  await native.getByRole('button', { name: '上传到图库', exact: true }).click(); await native.waitForURL(/\/media\/\d+$/);
  const id = Number(new URL(native.url()).pathname.split('/').pop()); owned.add(id); return id;
}
async function state(id, expected) {
  for (let i = 0; i < 120; i++) {
    const row = (await api('resources')).data.find(r => r.id === id);
    if (row?.derivative_status === expected) return row;
    await native.waitForTimeout(500);
  }
  throw new Error('Actual RAW processing did not reach ' + expected);
}
async function download(label) {
  const event = native.waitForEvent('download'); await native.getByRole('link', { name: label, exact: true }).click();
  const d = await event; assert.equal(await d.failure(), null); return readFile(await d.path());
}
try {
  panel = await browser.newPage(); panel.on('pageerror', e => errors.push(e.message)); await panel.goto(credentials.dashboard_url); await unlock(panel);
  // Private, uniquely marked copies keep this run from colliding with public originals
  // already indexed elsewhere while leaving the supplied samples untouched.
  fixtureTempDir = await mkdtemp(join(tmpdir(), 'visionsy-native-resource-'));
  async function copyWithMarker(file, label) {
    const dir = join(fixtureTempDir, label); await mkdir(dir, { recursive: true, mode: 0o700 });
    const target = join(dir, basename(file)); await copyFile(file, target);
    await appendFile(target, `\nVISIONSY-ACCEPTANCE-${suffix}-${randomUUID()}\n`);
    return target;
  }
  const rawCopy = await copyWithMarker(raw, 'positive');
  const noPreviewCopy = await copyWithMarker(noPreview, 'no-preview');
  const rawFixtureBytes = await readFile(rawCopy), noPreviewFixtureBytes = await readFile(noPreviewCopy);
  rawFixtureHash = createHash('sha256').update(rawFixtureBytes).digest('hex');
  noPreviewFixtureHash = createHash('sha256').update(noPreviewFixtureBytes).digest('hex');
  // Preserve pre-existing recovery fixtures, including aliases with identical hashes.
  for (let number = 1; ; number++) {
    const result = await api('resources?page=' + number);
    for (const row of result.data) existing.add(row.id);
    if (number >= result.last_page) break;
  }
  const source = (await api('sources')).data.find(s => s.root_path === '/data/visionsy/managed/acceptance-scan'); assert.ok(source);
  const gallery = (await api('galleries?source_id=' + source.id)).data.find(g => g.relative_path === ''); assert.ok(gallery);
  native = await browser.newPage({ acceptDownloads: true, reducedMotion: 'reduce' }); native.on('pageerror', e => errors.push(e.message));
  await native.goto(credentials.daemon_url + '/login'); await nativeLogin(native, credentials.daemon_admin_email, credentials.daemon_admin_password); await native.waitForURL('**/dashboard');
  let bad;
  execFileSync('docker', ['exec', 'visionsy-split-test-daemon-1', 'supervisorctl', '-c', '/etc/visionsy/supervisord.conf', 'stop', 'application:worker'], { stdio: 'pipe' });
  try {
    bad = await upload(noPreviewCopy, '无内嵌预览验收' + suffix, source, gallery);
    await native.getByText('预览正在生成，请稍后刷新。', { exact: true }).waitFor();
    console.log('PASS queued native upload explains pending preview while the owned test worker is stopped');
  } finally {
    execFileSync('docker', ['exec', 'visionsy-split-test-daemon-1', 'supervisorctl', '-c', '/etc/visionsy/supervisord.conf', 'start', 'application:worker'], { stdio: 'pipe' });
  }
  const failed = await state(bad, 'failed'); assert.ok(failed.derivative_error); await native.reload();
  // A failed supported format must explain its state, rather than claim the format has no web preview.
  if (!await native.getByText('预览生成失败', { exact: true }).count()) console.log('REPRO failed RAW is presented as unsupported format:', await native.getByText('该类型素材暂无网页预览（.dng）', { exact: true }).isVisible());
  assert.equal(await native.getByText('预览生成失败', { exact: true }).count(), 1, 'Supported media processing failure needs an explicit state');
  await visual(native, 'raw-failure-mobile', native.getByText('预览生成失败', { exact: true }), { width: 390, height: 844 });
  assert.deepEqual(await download('下载无水印原图'), noPreviewFixtureBytes);
  console.log('PASS RAW without an embedded JPEG reaches an explained failure state; its original still downloads intact');
  const fixtureRoot = process.env.VISIONSY_NATIVE_FIXTURE_ROOT || join(homedir(), 'docker-compose/visionsy-test/media/acceptance-scan');
  assert.ok(fixtureRoot.endsWith('/media/acceptance-scan')); assert.equal(basename(failed.relative_path), failed.relative_path);
  await unlink(join(fixtureRoot, failed.relative_path));
  // A normal scan of each registered view of this owned fixture must see its actual removal.
  const scanSources = (await api('sources')).data.filter(s => ['/data/visionsy/managed', source.root_path].includes(s.root_path));
  await native.waitForTimeout(1100);
  for (const s of scanSources) {
    const g = (await api('galleries?source_id=' + s.id)).data.find(g => g.relative_path === (s.id === source.id ? '' : 'acceptance-scan'));
    if (!g) continue;
    await nav('galleries'); await panel.locator(`[data-action=scan][data-id="${g.id}"]`).click();
    let done = false;
    for (let i = 0; i < 120; i++) {
      const after = (await api('galleries?source_id=' + s.id)).data.find(row => row.id === g.id);
      if (after.last_scanned_at !== g.last_scanned_at && after.scan_status === 'completed') { done = true; break; }
      await panel.waitForTimeout(500);
    }
    assert.ok(done, 'Actual gallery scan must complete after removal');
  }
  assert.equal((await api('resources')).data.find(r => r.id === bad).index_status, 'missing');
  await upload(noPreviewCopy, '丢失后重新上传验收' + suffix, source, gallery);
  console.log('PASS owned original removed on disk → UI scan marks it missing → same bytes reupload through native form succeeds');
  const id = await upload(rawCopy, 'RAW 预览验收' + suffix, source, gallery);
  const ready = await state(id, 'ready'); assert.equal(ready.is_raw, true); await native.reload();
  await native.locator('img[src$="/preview"]').evaluate(i => i.decode()); assert.deepEqual(await download('下载无水印原图'), rawFixtureBytes);
  await visual(native, 'raw-preview-desktop', native.locator('img[src$="/preview"]'), { width: 1440, height: 900 });
  const jpeg = await download('下载带水印压缩图'); assert.equal(jpeg.subarray(0, 2).toString('hex'), 'ffd8');
  console.log('PASS public DNG → real ExifTool extraction and worker derivatives → browser preview, watermarked JPEG and byte-identical RAW download');
  await native.getByRole('link', { name: '编辑信息', exact: true }).click(); await native.locator('input[name=title]').fill('原生编辑验收' + suffix); await native.locator('textarea[name=description]').fill('独立浏览器元数据检查'); await setTags(native.locator('form').filter({has:native.locator('[name=title]')}),['原生验收','raw']);
  await native.getByRole('button', { name: '保存修改', exact: true }).click(); await native.getByText('素材信息已更新。', { exact: true }).waitFor();
  assert.equal((await api('resources?q=原生编辑验收' + suffix)).data[0].id, id);
  await native.getByRole('button', { name: '归档素材', exact: true }).click(); await native.getByText('素材已归档，普通用户不再可见。', { exact: true }).waitFor();
  const guest = await browser.newPage(); assert.equal((await guest.goto(credentials.daemon_url + '/media/' + id)).status(), 403);
  await native.getByRole('button', { name: '恢复素材', exact: true }).click(); await native.getByText('素材已恢复。', { exact: true }).waitFor(); assert.equal((await guest.reload()).status(), 200);
  console.log('PASS native metadata edit, archive/guest denial and restore/guest recovery');
  await nav('groups'); await panel.getByRole('button', { name: '创建用户组', exact: true }).click(); await panel.locator('#edit-form [name=name]').fill('预览权限验收' + suffix); await panel.locator('#edit-form [name=can_browse]').check(); await save();
  groupId = (await api('groups')).data.find(g => g.name === '预览权限验收' + suffix).id;
  await nav('users'); await panel.getByRole('button', { name: '创建用户', exact: true }).click();
  for (const [name, value] of Object.entries({ display_name: '权限验收' + suffix, email, password })) await panel.locator('#edit-form [name=' + name + ']').fill(value);
  await panel.locator('#edit-form [name=user_group_id]').selectOption(String(groupId)); await save(); userId = (await api('users?q=' + email)).data[0].id;
  const reader = await browser.newPage({ reducedMotion: 'reduce' }); await reader.goto(credentials.daemon_url + '/login'); await nativeLogin(reader, email, password); await reader.waitForURL('**/dashboard');
  await reader.goto(credentials.daemon_url + '/media/' + id); await reader.locator('img[src$="/thumb"]').evaluate(i => i.decode());
  await reader.getByText('当前账号无高清预览权限，请联系管理员。', { exact: true }).waitFor();
  await visual(reader, 'group-denied-mobile', reader.getByText('当前账号无高清预览权限，请联系管理员。', { exact: true }), { width: 390, height: 844 });
  for (const path of ['/media/' + id + '/preview', '/media/' + id + '/download/original', '/media/' + id + '/edit', '/media/upload']) assert.equal((await reader.goto(credentials.daemon_url + path)).status(), 403, path);
  await nav('groups'); await panel.locator(`[data-action=edit][data-id="${groupId}"]`).click(); await panel.locator('#edit-form [name=can_preview]').check(); await save();
  await reader.goto(credentials.daemon_url + '/media/' + id); await reader.locator('img[src$="/preview"]').evaluate(i => i.decode());
  console.log('PASS group denies actual preview/original/edit/upload requests; group edit immediately restores preview for the existing browser session');
  native.on('dialog', d => d.accept()); await native.getByRole('button', { name: '删除', exact: true }).click(); await native.waitForURL(/\/media(?:\?.*)?$/); owned.delete(id);
  assert.equal((await guest.goto(credentials.daemon_url + '/media/' + id)).status(), 404);
  console.log('PASS native delete confirmation removes the owned RAW and returns to the media library; old URL is 404'); assert.deepEqual(errors, []);
} finally {
  try {
    if (panel && (owned.size || userId || groupId)) {
      if (userId) await api('users/' + userId, 'DELETE', {}); if (groupId) await api('groups/' + groupId, 'DELETE', {});
      // Only IDs owned by this run and aliases created by this run's scans (matched by the
      // private copies' unique hashes) are removable; pre-existing resources stay untouched.
      const hashes = new Set([rawFixtureHash, noPreviewFixtureHash].filter(Boolean));
      const ids = new Set(owned);
      if (hashes.size) {
        for (let number = 1; ; number++) {
          const result = await api('resources?page=' + number);
          for (const row of result.data) if (!existing.has(row.id) && hashes.has(row.checksum_sha256)) ids.add(row.id);
          if (number >= result.last_page) break;
        }
      }
      for (const id of ids) await api('resources/' + id, 'DELETE', {});
    }
  } finally {
    if (fixtureTempDir) await rm(fixtureTempDir, { recursive: true, force: true });
    await browser.close();
  }
}
