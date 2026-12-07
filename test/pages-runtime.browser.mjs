/** Local workerd + persistent local KV. Never connects a production Pages/KV binding. */
import assert from 'node:assert/strict';
import { readFile, open } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { credentials as daemon } from './browser-fixture.mjs';

const workspace = process.env.VISIONSY_PAGES_WORKSPACE;
const state = process.env.VISIONSY_PAGES_STATE;
const credentialPath = process.env.VISIONSY_PAGES_CREDENTIALS;
const wrangler = process.env.WRANGLER_BIN;
for (const value of [workspace, state, credentialPath, wrangler]) assert.ok(value && isAbsolute(value), 'Explicit local workspace, KV directory, credentials and Wrangler binary required');
const account = JSON.parse(await readFile(credentialPath, 'utf8'));
assert.equal(account.dashboard_url, 'http://localhost:8091');
assert.equal(new URL(daemon.daemon_url).origin, 'http://127.0.0.1:18082');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const errors = [], bodies = [], name = '本地运行时恢复实例';
let runtime;
const log = await open(join(state, '../pages-runtime-browser.log'), 'a', 0o600);
async function start() {
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
  for (const key of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_EMAIL', 'CF_API_TOKEN']) delete env[key];
  runtime = spawn(process.execPath, [wrangler, 'pages', 'dev', 'public', '--ip', '127.0.0.1', '--port', '8091', '--kv', 'DASHBOARD_KV', '--persist-to', state, '--compatibility-date', '2026-12-07', '--log-level', 'warn'], { cwd: workspace, env, detached: true, stdio: ['ignore', log.fd, log.fd] });
  for (let i = 0; i < 120; i++) {
    if (runtime.exitCode !== null) throw new Error('Local Pages runtime exited; inspect private runtime log');
    try { const response = await fetch(account.dashboard_url + '/api/session'); if (response.ok && (await response.json()).mode === 'cloud') return; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('Local Pages runtime did not become ready');
}
async function stop() {
  if (!runtime || runtime.exitCode !== null) return;
  const exited = new Promise(resolve => runtime.once('exit', resolve));
  process.kill(-runtime.pid, 'SIGTERM');
  await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 10000))]);
  if (runtime.exitCode === null) { process.kill(-runtime.pid, 'SIGKILL'); await exited; }
}
async function login(page, password = account.password) {
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (new URL(r.url()).origin === account.dashboard_url && r.postData()) bodies.push(r.postData()); });
  await page.goto(account.dashboard_url + '/#connections'); await page.locator('#auth-form').waitFor();
  await page.locator('[name=username]').fill(account.username); await page.locator('[name=password]').fill(password);
  if (await page.locator('[name=setup_token]').count()) {
    await page.locator('[name=confirm]').fill(password); await page.locator('[name=setup_token]').fill('wrong-local-setup-code');
    await page.locator('#auth-form button').click(); await page.locator('#auth-error').filter({ hasText: '初始化授权码无效' }).waitFor();
    await page.locator('[name=setup_token]').fill(account.setup_token);
  }
  await page.locator('#auth-form button').click(); await page.locator('.layout').waitFor();
}
async function rotate(page, current, password) {
  await page.locator('a.nav-link[href="#settings"]').click(); await page.locator('#password-form').waitFor();
  for (const [key, value] of Object.entries({ current_password: current, password, confirm: password })) await page.locator('#password-form [name=' + key + ']').fill(value);
  await page.locator('#password-form button').click(); await page.locator('#toast').filter({ hasText: '云端管理员密码已更新' }).waitFor();
}
try {
  await start();
  const a = await browser.newPage(), b = await browser.newPage(); await login(a);
  if (!await a.locator('.connection-card').count()) {
    await a.getByRole('button', { name: '添加 daemon', exact: true }).click(); const url = new URL(daemon.daemon_url);
    for (const [key, value] of Object.entries({ name, host: url.hostname, port: url.port, token: daemon.api_key })) await a.locator('#edit-form [name=' + key + ']').fill(value);
    await a.locator('#edit-form [name=protocol]').selectOption('http'); await a.locator('#probe').click(); await a.locator('#form-message').filter({ hasText: '连接成功' }).waitFor();
    await a.locator('#edit-form button[type=submit]').click(); await a.locator('#dialog').waitFor({ state: 'hidden' });
  }
  await login(b); await b.locator('.connection-card').filter({ hasText: name }).waitFor();
  await b.locator('a.nav-link[href="#overview"]').click(); await b.getByRole('heading', { name: '工作空间总览', exact: true }).waitFor();
  const cookies = await a.context().cookies(); const cookie = cookies.find(c => c.name === '__Host-visionsy_dashboard'); assert.ok(cookie?.httpOnly && cookie.secure && cookie.sameSite === 'Strict');
  const local = await b.evaluate(() => JSON.stringify({ ...localStorage })); assert.ok(!local.includes('visionsy.browserVault.v1'));
  assert.ok(!bodies.some(body => body.includes(daemon.api_key) || body.includes(account.password)), 'Plaintext connection key or password reached the local account API');
  console.log('PASS local Pages Functions setup authorization, real secure browser cookie/CSRF, persistent KV and independent-browser encrypted connection sync to actual isolated daemon');
  const changed = 'Pages-' + randomUUID(); await rotate(a, account.password, changed);
  await b.reload(); await b.locator('#auth-form').waitFor(); await login(b, changed); await b.locator('.connection-card').filter({ hasText: name }).waitFor();
  await rotate(a, changed, account.password);
  console.log('PASS local runtime password rotation invalidates the other browser session and new password preserves the encrypted connection; fixture password restored through UI');
  await stop(); await start();
  const fresh = await browser.newPage(); await login(fresh); assert.equal(await fresh.locator('[name=setup_token]').count(), 0); await fresh.locator('.connection-card').filter({ hasText: name }).waitFor();
  await fresh.locator('a.nav-link[href="#overview"]').click(); await fresh.getByRole('heading', { name: '工作空间总览', exact: true }).waitFor();
  await fresh.getByRole('button', { name: '退出登录', exact: true }).click(); await fresh.locator('#auth-form').waitFor();
  console.log('PASS actual workerd restart retains local KV account and encrypted connection; fresh browser unlocks and logout locks correctly'); assert.deepEqual(errors, []);
} finally { await browser.close(); await stop(); await log.close(); }
