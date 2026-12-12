/** Non-destructive browser check against an explicitly selected local persistent Dashboard. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const file = process.env.VISIONSY_LAYOUT_CREDENTIALS;
assert.ok(file, 'Select a private local test credentials file explicitly.');
const c = JSON.parse(readFileSync(file, 'utf8'));
const url = new URL(c.dashboard_url);
assert.equal(url.protocol, 'http:');
const octets=url.hostname.split('.').map(Number);
const privateHost=url.hostname==='localhost' || (octets.length===4 && octets.every(n=>Number.isInteger(n)&&n>=0&&n<=255)
  && (octets[0]===127 || octets[0]===10 || (octets[0]===192&&octets[1]===168) || (octets[0]===172&&octets[1]>=16&&octets[1]<=31)));
assert.ok(privateHost, 'Only an explicitly selected local test server is supported.');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
async function login(page) {
  await page.goto(c.dashboard_url);
  await page.locator('#auth-form').waitFor();
  assert.equal(await page.locator('[name=confirm]').count(), 0, 'Permanent account must already exist; this check never resets or creates it.');
  await page.locator('[name=username]').fill(c.dashboard_username);
  await page.locator('[name=password]').fill(c.dashboard_password);
  await page.locator('#auth-form button[type=submit]').click();
  await page.locator('.layout').waitFor();
  await page.getByRole('heading', { name: '工作空间总览', exact: true }).waitFor();
  assert.ok(await page.locator('#node-select option').count() > 1, 'Saved connection must be available.');
}
try {
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await login(page);
  const labels = await page.locator('#node-select option').allTextContents();
  await page.evaluate(() => localStorage.clear());
  await login(page);
  assert.deepEqual(await page.locator('#node-select option').allTextContents(), labels);
  const context = await browser.newContext();
  const other = await context.newPage(); await login(other);
  assert.deepEqual(await other.locator('#node-select option').allTextContents(), labels);
  await context.close(); assert.deepEqual(errors, []);
  console.log('PASS permanent local account: actual daemon overview, website-data clearing, and independent browser login preserve connections. Run again after restarting the same server to verify disk persistence.');
} finally { await browser.close(); }
