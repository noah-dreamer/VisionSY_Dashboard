/** Recover an explicitly identified test scan via Tasks, then consume actual CIFS media. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { homedir } from 'node:os';
import { credentials, unlock } from './browser-fixture.mjs';
import { nativeLogin } from './native-fixture.mjs';
assert.equal(new URL(credentials.daemon_url).origin, 'http://127.0.0.1:18080');
const retry = process.env.VISIONSY_RETRY_SCAN_UUID, forget = process.env.VISIONSY_FORGET_OWNED_UUID;
for (const value of [retry, forget].filter(Boolean)) assert.match(value, /^[a-f0-9-]{36}$/);
assert.ok(retry, 'Explicit UUID from the owned SMB outage scan is required');
const fixture = join(homedir(), 'docker-compose/visionsy-test/media/acceptance-smb');
assert.equal(execFileSync('findmnt', ['-n', '-o', 'FSTYPE', '--target', fixture], { encoding: 'utf8' }).trim(), 'cifs');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const p = await browser.newPage(); await p.goto(credentials.dashboard_url); await unlock(p);
  const api = path => p.evaluate(async ({ credentials, path }) => { if (!window.__acceptanceReader) { const { BrowserClient } = await import('/client.js'); const c = new BrowserClient(); await c.unlock(credentials.dashboard_username, credentials.dashboard_password); window.__acceptanceReader = c; } const c = window.__acceptanceReader; return c.remote(c.connections().active_id, path); }, { credentials, path });
  const source = (await api('sources')).data.find(s => s.root_path === '/data/visionsy/managed/acceptance-smb'); assert.ok(source);
  const gallery = (await api('galleries?source_id=' + source.id)).data.find(g => g.relative_path === ''); assert.ok(gallery);
  const before = (await api('resources?gallery_id=' + gallery.id)).data; assert.equal(before.length, 1);
  assert.ok((await api('tasks')).failed.some(j => j.uuid === retry));
  await p.locator('a.nav-link[href="#tasks"]').click(); await p.locator(`[data-action=retry-failed][data-id="${retry}"]`).click(); await p.locator('#edit-form button[type=submit]').click(); await p.locator('#dialog').waitFor({ state: 'hidden' });
  let recovered = false;
  for (let i = 0; i < 120; i++) { const g = (await api('galleries?source_id=' + source.id)).data.find(g => g.id === gallery.id); if (g.scan_status === 'completed' && g.last_scanned_at !== gallery.last_scanned_at) { recovered = true; break; } await p.waitForTimeout(500); }
  assert.ok(recovered); assert.ok(!(await api('tasks')).failed.some(j => j.uuid === retry));
  const rows = (await api('resources?gallery_id=' + gallery.id)).data; assert.equal(rows.length, 1); assert.equal(rows[0].id, before[0].id); assert.equal(rows[0].index_status, 'active');
  console.log('PASS Tasks retry executes the prior owned SMB outage scan after remount; media identity is preserved without duplicate indexing');
  await p.locator('a.nav-link[href="#galleries"]').click(); await p.locator('#search-form [name=q]').fill(gallery.name); await p.locator('#search-form [type=submit]').click(); await p.locator(`[data-action=browse][data-id="${gallery.id}"]`).click(); await p.locator(`[data-action=retry][data-id="${rows[0].id}"]`).click();
  let previewReady = false;
  for (let i = 0; i < 120; i++) { const row = (await api('resources?gallery_id=' + gallery.id)).data.find(r => r.id === rows[0].id); if (row.derivative_status === 'ready' && row.has_preview) { previewReady = true; break; } await p.waitForTimeout(500); }
  assert.ok(previewReady, 'Actual worker must rebuild preview on the writable CIFS fixture');
  const native = await browser.newPage({ reducedMotion: 'reduce', acceptDownloads: true }); await native.goto(credentials.daemon_url + '/login'); await nativeLogin(native, credentials.daemon_admin_email, credentials.daemon_admin_password); await native.waitForURL('**/dashboard'); await native.goto(credentials.daemon_url + '/media/' + rows[0].id); await native.locator('img[src$="/preview"]').evaluate(i => i.decode());
  const event = native.waitForEvent('download'); await native.getByRole('link', { name: '下载无水印原图', exact: true }).click(); const d = await event; assert.equal(await d.failure(), null); assert.equal(basename(rows[0].relative_path), rows[0].relative_path); assert.deepEqual(await readFile(await d.path()), await readFile(join(fixture, rows[0].relative_path)));
  console.log('PASS remounted real local CIFS file previews and downloads through the native browser with exact original bytes; external NAS remains untested');
  if (forget) { assert.ok((await api('tasks')).failed.some(j => j.uuid === forget)); await p.locator('a.nav-link[href="#tasks"]').click(); await p.locator(`[data-action=forget-failed][data-id="${forget}"]`).click(); await p.locator('#edit-form button[type=submit]').click(); await p.locator('#dialog').waitFor({ state: 'hidden' }); assert.ok(!(await api('tasks')).failed.some(j => j.uuid === forget)); console.log('PASS Tasks forget removes only the explicitly owned failed RAW job record through confirmation UI'); }
} finally { await browser.close(); }
