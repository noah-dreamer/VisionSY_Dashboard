import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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

  const hero = await fetch(base + '/campus.webp');
  assert.equal(hero.status, 200, '/campus.webp');
  assert.equal(hero.headers.get('content-type'), 'image/webp', '/campus.webp must use the image/webp MIME type');
  assert.equal(hero.headers.get('set-cookie'), null, '/campus.webp');

  const pageUrl = new URL(base + '/index.html');
  const html = await (await fetch(pageUrl)).text();
  const stylesheetHrefs = [...html.matchAll(/<link\b[^>]*>/gi)]
    .filter(([tag]) => /\brel\s*=\s*["']?[^"'>]*\bstylesheet\b/i.test(tag))
    .map(([tag]) => tag.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i))
    .filter(Boolean)
    .map(match => match[1] || match[2] || match[3]);
  assert.ok(stylesheetHrefs.length > 0, 'index.html must reference at least one stylesheet');
  let localStylesheets = 0;
  for (const href of stylesheetHrefs) {
    const url = new URL(href, pageUrl);
    if (url.origin !== pageUrl.origin) continue;
    localStylesheets += 1;
    const response = await fetch(url);
    assert.equal(response.status, 200, `Referenced stylesheet must be served: ${href}`);
    assert.match(response.headers.get('content-type') || '', /^text\/css\b/i, `Referenced stylesheet content type: ${href}`);
  }
  assert.ok(localStylesheets > 0, 'index.html must reference at least one same-origin stylesheet');

  const edition = await fetch(base + '/edition.css');
  if (existsSync(new URL('../public/edition.css', import.meta.url))) {
    assert.equal(edition.status, 200, '/edition.css');
    assert.match(edition.headers.get('content-type') || '', /^text\/css\b/i, '/edition.css content type');
  } else {
    assert.equal(edition.status, 404, 'A missing /edition.css must be 404, not 500');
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
