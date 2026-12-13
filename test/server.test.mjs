import test from 'node:test';
import assert from 'node:assert/strict';
import { createDashboard } from '../server.mjs';

test('static server keeps the direct-connect CSP and exposes no account or API backend', async t => {
  // Options that used to enable a local account are intentionally ignored.
  const { server } = createDashboard({ dataDir: '/tmp/visionsy-dashboard-test-should-not-exist' });
  server.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;

  for (const path of ['/', '/index.html', '/app.js', '/client.js', '/browse-state.js', '/tag-input.js', '/entity-picker.js', '/style.css', '/logo.png', '/favicon.ico']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('set-cookie'), null, path);
  }

  const page = await fetch(base + '/');
  assert.match(page.headers.get('content-security-policy'), /connect-src 'self' http: https:/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal(page.headers.get('cache-control'), 'no-store');

  const health = await fetch(base + '/health');
  assert.deepEqual(await health.json(), { ok: true, mode: 'static' });

  for (const path of ['/api/session', '/api/setup', '/api/login', '/api/connections', '/api/daemon/any/info', '/cloud-client.js', '/crypto.js', '/../server.mjs']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get('set-cookie'), null, path);
  }
  assert.equal((await fetch(base + '/', { method: 'POST', body: 'secret' })).status, 404);
});
