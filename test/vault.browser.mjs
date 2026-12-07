/** Actual local Dashboard settings, vault rotation and cross-tab locking. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { credentials, unlock } from './browser-fixture.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const errors = [], newPassword = 'Vault-' + randomUUID();
try {
  const context = await browser.newContext();
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message)); await page.goto(credentials.dashboard_url); await unlock(page);
  const other = await context.newPage(); other.on('pageerror', e => errors.push(e.message)); await other.goto(credentials.dashboard_url); await unlock(other);
  await page.locator('a.nav-link[href="#settings"]').click(); await page.locator('#password-form').waitFor();
  const fill = async (current, password, confirm = password) => {
    for (const [name, value] of Object.entries({ current_password: current, password, confirm })) await page.locator('#password-form [name=' + name + ']').fill(value);
    await page.locator('#password-form button').click();
  };
  await fill(credentials.dashboard_password, newPassword, newPassword + '-mismatch'); await page.locator('#toast').filter({ hasText: '两次新密码不一致。' }).waitFor();
  await fill('wrong-' + randomUUID(), newPassword); await page.locator('#toast').filter({ hasText: '当前密码不正确。' }).waitFor();
  await fill(credentials.dashboard_password, newPassword); await page.locator('#toast').filter({ hasText: '当前浏览器的连接解锁密码已更新。' }).waitFor();
  assert.equal(await page.locator('#password-form [name=password]').inputValue(), '');
  await other.locator('#auth-form').waitFor();
  console.log('PASS local Dashboard password mismatch/wrong-current feedback, successful vault rotation, cleared form and automatic locking in another open tab');
  await page.reload(); await page.locator('#auth-form').waitFor();
  await page.locator('[name=username]').fill(credentials.dashboard_username); await page.locator('[name=password]').fill(credentials.dashboard_password); await page.locator('#auth-form button').click();
  await page.locator('#auth-error').filter({ hasText: /用户名或密码不正确/ }).waitFor();
  await page.locator('[name=password]').fill(newPassword); await page.locator('#auth-form button').click(); await page.locator('.layout').waitFor();
  assert.equal(await page.locator('#node-select option').count(), 2);
  await page.locator('a.nav-link[href="#overview"]').click(); await page.getByRole('heading', { name: '工作空间总览', exact: true }).waitFor();
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  for (const value of [credentials.api_key, credentials.dashboard_password, newPassword]) assert.ok(!stored.includes(value));
  console.log('PASS reload rejects old unlock password; new password preserves encrypted connection and reads the actual local daemon'); assert.deepEqual(errors, []);
} finally { await browser.close(); }
