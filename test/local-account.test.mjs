import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDashboard } from '../server.mjs';
import { CloudClient } from '../public/cloud-client.js';

// lib/cloud-account.js uses Web Crypto; Node 18 may not expose it globally.
globalThis.crypto ||= webcrypto;

const USERNAME = 'admin';
const PASSWORD = 'local-only-test-password';
const SETUP_TOKEN = 'test-only-local-setup-token';
const CONNECTION = {
  name: 'Local fixture',
  host: '127.0.0.1',
  protocol: 'http',
  port: 8000,
  token: 'vsy_0123456789ab.' + 'a'.repeat(64),
};
const noRemote = async () => { throw new Error('daemon proxy is forbidden in this test'); };

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'visionsy-local-account-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function start(t, options) {
  const dashboard = createDashboard(options);
  const { server } = dashboard;
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(() => resolve()));
  };
  t.after(close);
  return { ...dashboard, base, close };
}

// Minimal browser cookie jar: real fetch does not keep cookies, so this shim
// forwards Set-Cookie into later requests and pins same-origin Origins.
function browser(base) {
  const cookies = new Map();
  const setCookieHeaders = [];
  const cookieHeader = () => [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  const fetchLocal = async (path, options = {}) => {
    const headers = new Headers(options.headers || {});
    headers.set('Origin', base);
    const cookie = cookieHeader();
    if (cookie) headers.set('Cookie', cookie);
    const response = await fetch(new URL(path, base), { ...options, headers, redirect: 'error' });
    const raw = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
    for (const value of raw) {
      setCookieHeaders.push(value);
      const pair = value.split(';', 1)[0];
      const at = pair.indexOf('=');
      if (at < 0) continue;
      const name = pair.slice(0, at), val = pair.slice(at + 1);
      if (!val || /(?:^|;)\s*Max-Age=0(?:;|$)/i.test(value)) cookies.delete(name);
      else cookies.set(name, val);
    }
    return response;
  };
  return { fetchLocal, cookieHeader, setCookieHeaders, cookies };
}

function clientFor(origin, setup = false) {
  const context = browser(origin);
  const client = new CloudClient(
    { setup_required: setup },
    { fetchLocal: context.fetchLocal, fetchRemote: noRemote },
  );
  return { context, client };
}

test('default dashboard still serves 404 for the account API', async t => {
  const saved = [process.env.DASHBOARD_DATA_DIR, process.env.DASHBOARD_LOCAL_HTTP];
  delete process.env.DASHBOARD_DATA_DIR;
  delete process.env.DASHBOARD_LOCAL_HTTP;
  let app;
  try {
    app = await start(t);
  } finally {
    if (saved[0] === undefined) delete process.env.DASHBOARD_DATA_DIR; else process.env.DASHBOARD_DATA_DIR = saved[0];
    if (saved[1] === undefined) delete process.env.DASHBOARD_LOCAL_HTTP; else process.env.DASHBOARD_LOCAL_HTTP = saved[1];
  }
  const response = await fetch(app.base + '/api/session');
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('set-cookie'), null);
});

test('CloudClient setup, a second client login and encrypted vault persistence across restart', async t => {
  const dir = await workspace(t);
  const first = await start(t, { dataDir: dir, localHttp: true, setupToken: SETUP_TOKEN });
  const { context: setupContext, client: setupClient } = clientFor(first.base, true);

  await setupClient.unlock(USERNAME, PASSWORD, true, SETUP_TOKEN);
  assert.equal(setupClient.session().authenticated, true);
  assert.deepEqual(setupClient.connections().data, []);

  // Explicit local HTTP keeps its own cookie name and drops Secure.
  const cookie = setupContext.setCookieHeaders.find(value => value.startsWith('visionsy_dashboard_local='));
  assert.ok(cookie, 'local cookie was issued');
  assert.doesNotMatch(cookie, /;\s*Secure\b/i);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);

  assert.equal((await readFile(join(dir, 'setup-token.txt'), 'utf8')).trim(), SETUP_TOKEN);
  assert.ok(!(await readFile(join(dir, 'settings.json'), 'utf8')).includes(SETUP_TOKEN));

  await setupClient.api('/api/connections', 'POST', CONNECTION);
  const id = setupClient.connections().active_id;
  assert.ok(id);
  assert.equal(setupClient.connections().data[0].name, CONNECTION.name);
  assert.equal(setupClient.connections().data[0].token, undefined);
  assert.equal(setupClient.connection(id).token, CONNECTION.token);

  // At rest only the encrypted vault may hold connection or credential data.
  const state = await readFile(join(dir, 'state.json'), 'utf8');
  for (const plaintext of [PASSWORD, SETUP_TOKEN, CONNECTION.token, CONNECTION.host, CONNECTION.name]) {
    assert.ok(!state.includes(plaintext), `state.json leaks ${plaintext}`);
  }
  for (const file of ['settings.json', 'state.json', 'setup-token.txt']) {
    assert.equal((await stat(join(dir, file))).mode & 0o777, 0o600, file);
  }

  // A distinct browser context logs in with the password and decrypts the same vault.
  const { context: loginContext, client: loginClient } = clientFor(first.base, false);
  await loginClient.unlock(USERNAME, PASSWORD, false);
  assert.notEqual(loginContext.cookieHeader(), setupContext.cookieHeader());
  assert.equal(loginClient.connections().data[0].name, CONNECTION.name);
  assert.equal(loginClient.connection(id).token, CONNECTION.token);
  assert.equal((await (await fetch(first.base + '/api/session', {
    headers: { Cookie: setupContext.cookieHeader() },
  })).json()).authenticated, true);

  // CSRF: a foreign Origin and a missing token are both rejected.
  const crossOrigin = await fetch(first.base + '/api/vault', {
    method: 'PUT',
    headers: {
      Origin: 'http://evil.example',
      'Content-Type': 'application/json',
      Cookie: setupContext.cookieHeader(),
      'X-CSRF-Token': setupClient.csrf,
    },
    body: '{}',
  });
  assert.equal(crossOrigin.status, 403);
  const missingCsrf = await fetch(first.base + '/api/vault', {
    method: 'PUT',
    headers: { Origin: first.base, 'Content-Type': 'application/json', Cookie: setupContext.cookieHeader() },
    body: '{}',
  });
  assert.equal(missingCsrf.status, 403);

  // Restart in the same directory. Supplying a different token must not
  // regenerate settings, the setup hash or the encrypted state.
  const settingsBefore = await readFile(join(dir, 'settings.json'), 'utf8');
  const stateBefore = await readFile(join(dir, 'state.json'), 'utf8');
  await first.close();
  const second = await start(t, { dataDir: dir, localHttp: true, setupToken: 'different-test-only-token' });

  assert.equal(await readFile(join(dir, 'settings.json'), 'utf8'), settingsBefore);
  assert.equal(await readFile(join(dir, 'state.json'), 'utf8'), stateBefore);
  assert.equal((await readFile(join(dir, 'setup-token.txt'), 'utf8')).trim(), SETUP_TOKEN);
  const health = await (await fetch(second.base + '/health')).json();
  assert.equal(health.mode, 'local-account');
  assert.equal(health.persistent, true);
  assert.equal(health.local_http, true);

  // The signed session cookie outlives the process because the secret was reused.
  const resumedContext = browser(second.base);
  for (const [name, value] of setupContext.cookies) resumedContext.cookies.set(name, value);
  const resumed = await (await fetch(second.base + '/api/session', {
    headers: { Cookie: resumedContext.cookieHeader() },
  })).json();
  assert.equal(resumed.authenticated, true);
  assert.equal(resumed.setup_required, false);

  // Re-initialization stays closed even with a differently supplied token.
  const lateSetup = await fetch(second.base + '/api/setup', {
    method: 'POST',
    headers: { Origin: second.base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USERNAME, proof: '0'.repeat(64), setup_token: 'different-test-only-token' }),
  });
  assert.equal(lateSetup.status, 409);

  // A new login after restart proves the encrypted vault persisted server-side.
  const { client: freshClient } = clientFor(second.base, false);
  await freshClient.unlock(USERNAME, PASSWORD, false);
  assert.equal(freshClient.connections().data[0].name, CONNECTION.name);
  assert.equal(freshClient.connection(id).token, CONNECTION.token);
  assert.equal(await readFile(join(dir, 'state.json'), 'utf8'), stateBefore);
});

test('interrupted bootstrap adopts the persisted token and never overwrites it', async t => {
  const dir = await workspace(t);
  const tokenFile = join(dir, 'setup-token.txt');
  const interruptedToken = 'interrupted-bootstrap-token';
  await writeFile(tokenFile, interruptedToken, { mode: 0o600 });

  // Simulate a crash after the token was written but before settings existed.
  // The supplied token must be ignored in favour of the on-disk one.
  const first = await start(t, { dataDir: dir, localHttp: true, setupToken: 'supplied-but-ignored-token' });
  const settingsBefore = await readFile(join(dir, 'settings.json'), 'utf8');
  const expectedHash = createHash('sha256').update(interruptedToken).digest('hex');
  assert.ok(settingsBefore.includes(`"setupHash":"${expectedHash}"`));
  assert.ok(!settingsBefore.includes('supplied-but-ignored-token'));
  assert.equal((await readFile(tokenFile, 'utf8')).trim(), interruptedToken);

  const { client } = clientFor(first.base, true);
  await client.unlock(USERNAME, PASSWORD, true, interruptedToken);
  assert.equal(client.session().authenticated, true);

  // A restart with yet another supplied token keeps the recovered settings
  // and token byte-for-byte stable.
  await first.close();
  const second = await start(t, { dataDir: dir, localHttp: true, setupToken: 'another-supplied-token' });
  assert.equal(await readFile(join(dir, 'settings.json'), 'utf8'), settingsBefore);
  assert.equal((await readFile(tokenFile, 'utf8')).trim(), interruptedToken);

  const { client: restarted } = clientFor(second.base, false);
  await restarted.unlock(USERNAME, PASSWORD, false);
  assert.equal(restarted.session().authenticated, true);
});

test('an empty persisted setup token is an error, not minted credentials', async t => {
  const dir = await workspace(t);
  await writeFile(join(dir, 'setup-token.txt'), '', { mode: 0o600 });

  assert.throws(
    () => createDashboard({ dataDir: dir, localHttp: true, setupToken: 'supplied-token' }),
    /setup token/i,
  );
  await assert.rejects(readFile(join(dir, 'settings.json')), { code: 'ENOENT' });
});

test('secure mode keeps the __Host cookie name and Secure flag', async t => {
  const dir = await workspace(t);
  const app = await start(t, { dataDir: dir, localHttp: false, setupToken: SETUP_TOKEN });
  const { context, client } = clientFor(app.base, true);

  await client.unlock(USERNAME, PASSWORD, true, SETUP_TOKEN);
  const cookie = context.setCookieHeaders.find(value => value.startsWith('__Host-visionsy_dashboard='));
  assert.ok(cookie, 'secure cookie was issued');
  assert.match(cookie, /;\s*Secure\b/i);
  assert.doesNotMatch(cookie, /visionsy_dashboard_local/);

  const session = await (await fetch(app.base + '/api/session', {
    headers: { Cookie: context.cookieHeader() },
  })).json();
  assert.equal(session.authenticated, true);
  assert.equal((await (await fetch(app.base + '/health')).json()).local_http, false);
});
