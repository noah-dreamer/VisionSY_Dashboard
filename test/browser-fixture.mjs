import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const credentials = JSON.parse(readFileSync(process.env.VISIONSY_LAYOUT_CREDENTIALS || join(homedir(), 'docker-compose/visionsy-test/credentials.json'), 'utf8'));

export async function unlock(page) {
  // A refresh keeps the sessionStorage connection, so the layout may already be
  // open. Otherwise use the direct-connect panel; there is no dashboard login.
  await page.waitForFunction(() => document.querySelector('.layout') || document.querySelector('#connect-form'));
  if (await page.locator('.layout').count()) return;

  const daemon = new URL(credentials.daemon_url);
  await page.locator('#connect-form input[name=name]').fill('本机媒体服务');
  await page.locator('#connect-form input[name=url]').fill(daemon.origin);
  await page.locator('#connect-form input[name=token]').fill(credentials.api_key);
  // Without a dashboard account there is no signed-in-but-disconnected state;
  // connecting is required to reach the workspace.
  await page.locator('#connect-form button[type=submit]').click();
  await page.locator('.layout').waitFor();
}
