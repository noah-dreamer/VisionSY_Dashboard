import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { BrowserClient, rememberedStorageKey, sessionStorageKey, validateConnection } from '../public/client.js';
globalThis.crypto ||= webcrypto;

const token = 'vsy_0123456789ab.' + 'c'.repeat(64);
const secondToken = 'vsy_abcdefabcdef.' + 'd'.repeat(64);
const connection = { name: 'Test daemon', url: 'http://127.0.0.1:8000', token };

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
}

function fixture(fetchRemote = () => { throw new Error('Unexpected network request'); }) {
  const sessionStorage = memoryStorage(), localStorage = memoryStorage();
  return {
    sessionStorage,
    localStorage,
    client: new BrowserClient({ sessionStorage, localStorage, fetchRemote }),
  };
}

function infoResponse(overrides = {}) {
  return new Response(JSON.stringify({ product: 'visionsy-daemon', api_version: 1, name: 'Media', version: '1.2.3', ...overrides }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('service addresses are origin-only and a changed address never reuses the old key', () => {
  const parsed = validateConnection(connection);
  assert.equal(parsed.baseUrl, 'http://127.0.0.1:8000');
  assert.equal(parsed.url, 'http://127.0.0.1:8000');
  assert.equal(parsed.protocol, 'http');
  assert.equal(parsed.host, '127.0.0.1');
  assert.equal(parsed.port, 8000);
  assert.equal(validateConnection({ ...connection, name: '' }).name, '127.0.0.1:8000');
  assert.equal(validateConnection({ ...connection, url: 'http://[::1]:8000' }).baseUrl, 'http://[::1]:8000');
  assert.equal(validateConnection({ ...connection, url: 'https://media.example.com' }).port, 443);

  for (const change of [
    { url: 'http://127.0.0.1:8000/api' },
    { url: 'http://127.0.0.1:8000/path/..' },
    { url: 'http://127.0.0.1:8000?token=secret' },
    { url: 'http://127.0.0.1:8000#fragment' },
    { url: 'http://user:pass@127.0.0.1:8000' },
    { url: 'ftp://127.0.0.1:8000' },
    { url: 'http://0.0.0.0:8000' },
    { url: 'http://169.254.10.1:8000' },
    { url: 'http://127.0.0.1:0' },
    { url: '127.0.0.1:8000' },
    { token: 'not-a-management-key' },
    { name: 'x'.repeat(81) },
  ]) assert.throws(() => validateConnection({ ...connection, ...change }));

  const previous = validateConnection(connection);
  assert.equal(validateConnection({ ...connection, name: 'Renamed', token: '' }, previous).token, token);
  assert.throws(
    () => validateConnection({ ...connection, url: 'http://127.0.0.1:8001', token: '' }, previous),
    /重新填写管理密钥/,
  );
  const changed = validateConnection({ ...connection, url: 'http://127.0.0.1:8001', token: secondToken }, previous);
  assert.equal(changed.token, secondToken);
  assert.equal(changed.baseUrl, 'http://127.0.0.1:8001');
});

test('connect verifies /info, then management requests go directly to the selected service with Bearer auth', async () => {
  const calls = [];
  const { client } = fixture(async (url, options) => {
    calls.push({ url, options });
    return infoResponse();
  });

  const result = await client.connect(connection);
  const id = client.connections().active_id;
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:8000/api/management/v1/info');
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${token}`);
  assert.equal(calls[0].options.credentials, 'omit');
  assert.equal(calls[0].options.redirect, 'error');
  assert.ok(!calls[0].url.includes(token));
  assert.equal(result.info.product, 'visionsy-daemon');
  assert.equal(client.session().authenticated, true);
  assert.equal(client.connections().data[0].token, undefined);

  await client.remote(id, 'info');
  assert.equal(calls.length, 2);
  await assert.rejects(() => client.remote(id, 'keys'), /管理接口不存在/);
  assert.equal(calls.length, 2);

  const incompatible = fixture(async () => infoResponse({ product: 'other-dashboard' }));
  await assert.rejects(() => incompatible.client.connect(connection), /不兼容/);
  assert.equal(incompatible.client.session().authenticated, false);
  assert.equal(incompatible.sessionStorage.getItem(sessionStorageKey), null);

  client.pageProtocol = 'https:';
  await assert.rejects(() => client.remote(id, 'info'), /HTTPS/);
});

test('connections default to sessionStorage, remember uses localStorage, and disconnect/forget clear the right scope', async () => {
  const fetchRemote = async () => infoResponse();
  const { client, sessionStorage, localStorage } = fixture(fetchRemote);

  await client.connect(connection);
  assert.ok(sessionStorage.getItem(sessionStorageKey));
  assert.equal(localStorage.getItem(rememberedStorageKey), null);

  const refreshed = new BrowserClient({ sessionStorage, localStorage, fetchRemote });
  assert.equal(refreshed.session().authenticated, true);
  assert.equal(refreshed.connections().active_id, client.connections().active_id);

  const second = { name: 'Remembered service', url: 'https://media.example.com', token: secondToken };
  await client.connect({ ...second, remember: true });
  assert.equal(client.connections().data.length, 2);
  const remembered = localStorage.getItem(rememberedStorageKey);
  assert.ok(remembered.includes(secondToken), 'remembered keys are plaintext by design');
  assert.ok(remembered.includes('https://media.example.com'));

  const secondId = client.connections().data.find(record => record.name === second.name).id;
  await client.activate(secondId);
  assert.equal(client.connections().active_id, secondId);

  client.disconnect();
  assert.equal(sessionStorage.getItem(sessionStorageKey), null);
  assert.equal(client.session().authenticated, false);
  assert.ok(localStorage.getItem(rememberedStorageKey));

  const fresh = new BrowserClient({ sessionStorage, localStorage, fetchRemote });
  assert.equal(fresh.session().authenticated, false);
  const saved = fresh.savedConnections().data;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, second.name);
  assert.equal(saved[0].token, undefined);

  await fresh.useSaved(saved[0].id);
  assert.equal(fresh.session().authenticated, true);
  assert.equal(fresh.connections().active_id, saved[0].id);

  fresh.disconnect();
  fresh.forgetSaved();
  assert.equal(localStorage.getItem(rememberedStorageKey), null);
  assert.equal(fresh.savedConnections().data.length, 0);
  assert.equal(new BrowserClient({ sessionStorage, localStorage, fetchRemote }).savedConnections().data.length, 0);
});
