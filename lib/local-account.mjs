// Optional persistent local account adapter for server.mjs.
// The account and vault protocol remains lib/cloud-account.js; this module only
// adds a private disk-backed KV, local settings/bootstrap token, Node HTTP
// bridging and cookie translation for explicit local HTTP mode.
import { createHash, randomBytes, webcrypto } from 'node:crypto';
import { chmodSync, closeSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import { open, rename, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { handleAccount } from './cloud-account.js';

// lib/cloud-account.js relies on Web Crypto. Node 18 may not expose it globally.
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const ACCOUNT_COOKIE = '__Host-visionsy_dashboard';
const LOCAL_COOKIE = 'visionsy_dashboard_local';
const MAX_BODY = 1100000;
const MAX_STATE = 2 * 1024 * 1024;
const SETTINGS_FILE = 'settings.json';
const STATE_FILE = 'state.json';
const TOKEN_FILE = 'setup-token.txt';
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const sha256 = value => createHash('sha256').update(value).digest('hex');

function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error('Local account storage is unavailable.');
  }
}

function readSettings(file) {
  const raw = readText(file);
  if (raw === null) return null;
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Local account settings are invalid.');
  }
  if (!value || value.version !== 1 || typeof value.sessionSecret !== 'string' || !/^[a-f0-9]{64,}$/.test(value.sessionSecret) || typeof value.setupHash !== 'string' || !/^[a-f0-9]{64}$/.test(value.setupHash)) {
    throw new Error('Local account settings are invalid.');
  }
  return value;
}

// Create a private file without ever replacing an existing one. A concurrent
// first start loses the race and reads the winner's settings instead.
function writeExclusive(file, text) {
  let descriptor;
  try {
    descriptor = openSync(file, 'wx', 0o600);
    writeSync(descriptor, text);
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw new Error('Local account storage is unavailable.');
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
    try { chmodSync(file, 0o600); } catch {}
  }
}

function readToken(file) {
  const raw = readText(file);
  return raw === null ? '' : raw.trim();
}

function readState(file) {
  const raw = readText(file);
  if (raw === null) return {};
  if (Buffer.byteLength(raw) > MAX_STATE) throw new Error('Local account storage is too large.');
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('Local account storage is invalid.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Local account storage is invalid.');
  const entries = {};
  for (const [key, record] of Object.entries(data)) {
    if (UNSAFE_KEYS.has(key) || !record || typeof record.value !== 'string' || typeof record.expires !== 'number') continue;
    if (record.expires && record.expires <= Date.now()) continue;
    entries[key] = { value: record.value, expires: record.expires || 0 };
  }
  return entries;
}

function initialize(dataDir, setupToken) {
  const dir = resolve(dataDir);
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch {
    throw new Error('Local account storage is unavailable.');
  }
  try { chmodSync(dir, 0o700); } catch {}

  const paths = {
    settings: join(dir, SETTINGS_FILE),
    state: join(dir, STATE_FILE),
    token: join(dir, TOKEN_FILE),
  };
  let settings = readSettings(paths.settings);
  if (!settings) {
    // Create the token before settings so an interrupted first start cannot
    // leave a valid setup hash whose token was never persisted. A pre-existing
    // token file is authoritative, including when another process won the race.
    let token = readToken(paths.token);
    if (!token && typeof setupToken === 'string' && setupToken) token = setupToken;
    if (!token) token = randomBytes(32).toString('hex');
    writeExclusive(paths.token, token);

    // Read back the winning token; never mint credentials from a missing or
    // empty file, which would produce a setup hash no token can satisfy.
    token = readToken(paths.token);
    if (!token) throw new Error('Local account setup token is invalid.');

    const fresh = { version: 1, sessionSecret: randomBytes(32).toString('hex'), setupHash: sha256(token) };
    if (writeExclusive(paths.settings, JSON.stringify(fresh))) {
      settings = fresh;
    } else {
      settings = readSettings(paths.settings);
      if (!settings) throw new Error('Local account settings are invalid.');
    }
  }
  const entries = readState(paths.state);
  try { chmodSync(paths.state, 0o600); } catch {}
  return { dir, paths, settings, entries };
}

// Same-directory temporary file plus rename: readers see either the old state
// file or the complete new one, never a partial write.
async function writeAtomic(file, text) {
  const temporary = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    const handle = await open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(text, 'utf8');
      await handle.chmod(0o600);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, file);
  } catch {
    await unlink(temporary).catch(() => {});
    throw new Error('Local account storage is unavailable.');
  }
}

class DiskKV {
  constructor(file, entries) {
    this.file = file;
    this.entries = entries;
  }

  async get(key, format) {
    const record = this.entries[key];
    if (!record) return null;
    if (record.expires && record.expires <= Date.now()) {
      delete this.entries[key];
      return null;
    }
    if (format === 'json') {
      try { return JSON.parse(record.value); } catch { return null; }
    }
    return record.value;
  }

  async put(key, value, options = {}) {
    if (typeof key !== 'string' || typeof value !== 'string' || UNSAFE_KEYS.has(key)) throw new Error('Local account storage rejected a value.');
    const now = Date.now();
    const next = {};
    for (const [name, record] of Object.entries(this.entries)) {
      if (!record.expires || record.expires > now) next[name] = record;
    }
    const ttl = Number(options.expirationTtl);
    next[key] = { value, expires: Number.isFinite(ttl) && ttl > 0 ? now + ttl * 1000 : 0 };
    const text = JSON.stringify(next);
    if (Buffer.byteLength(text) > MAX_STATE) throw new Error('Local account storage is full.');
    await writeAtomic(this.file, text);
    this.entries = next;
  }
}

function requestUrl(req, localHttp) {
  const host = String(req.headers.host || '127.0.0.1');
  let protocol = 'http';
  // Only a trusted reverse proxy can turn the plain Node listener into HTTPS.
  // Explicit local HTTP mode always uses http and translates cookies instead.
  if (!localHttp) {
    const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (forwarded === 'https') protocol = 'https';
  }
  try {
    return new URL(String(req.url || '/'), `${protocol}://${host}`);
  } catch {
    return null;
  }
}

function translateCookies(header, localHttp) {
  if (!localHttp) return String(header || '');
  const source = String(header || '');
  let local;
  const kept = [];
  for (const part of source.split(';').map(value => value.trim()).filter(Boolean)) {
    if (part.startsWith(`${LOCAL_COOKIE}=`)) local = part.slice(LOCAL_COOKIE.length + 1);
    else if (!part.startsWith(`${ACCOUNT_COOKIE}=`)) kept.push(part);
  }
  if (local !== undefined) kept.push(`${ACCOUNT_COOKIE}=${local}`);
  return kept.join('; ');
}

function translateSetCookie(value) {
  return value
    .replace(new RegExp(`${ACCOUNT_COOKIE}=`, 'g'), `${LOCAL_COOKIE}=`)
    .replace(/;\s*Secure\b/gi, '');
}

function requestHeaders(req, localHttp) {
  const headers = new Headers();
  for (const name of ['accept', 'content-type', 'origin', 'x-csrf-token', 'cf-connecting-ip', 'user-agent']) {
    const value = req.headers[name];
    if (value !== undefined) headers.set(name, String(value));
  }
  const cookie = translateCookies(req.headers.cookie, localHttp);
  if (cookie) headers.set('cookie', cookie);
  return headers;
}

function sendJson(res, status, body) {
  if (res.destroyed || res.writableEnded) return;
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(text);
}

function readBody(req, res) {
  if (req.method === 'GET' || req.method === 'HEAD') {
    req.resume();
    return Promise.resolve(undefined);
  }
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > MAX_BODY) {
    // Drain without buffering so the client can receive the bounded error.
    req.resume();
    sendJson(res, 413, { message: '请求过大。' });
    return Promise.resolve(null);
  }
  return new Promise(resolve => {
    const chunks = [];
    let size = 0;
    let settled = false;
    // A disconnected client emits 'aborted' instead of 'end'; settle so the
    // request pipeline is released and no response is attempted afterwards.
    const onAborted = () => settle(null);
    const settle = value => {
      if (settled) return;
      settled = true;
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
      resolve(value);
    };
    const reject = () => {
      if (settled) return;
      req.pause();
      req.resume();
      sendJson(res, 413, { message: '请求过大。' });
      settle(null);
    };
    const onData = chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY) reject();
      else chunks.push(chunk);
    };
    const onEnd = () => settle(size ? Buffer.concat(chunks, size) : undefined);
    const onError = () => {
      if (settled) return;
      sendJson(res, 400, { message: '请求内容无效。' });
      settle(null);
    };
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

function readSetCookies(headers) {
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const value = headers.get('set-cookie');
  return value ? [value] : [];
}

async function sendResponse(res, response, localHttp) {
  if (res.headersSent || res.writableEnded) return;
  const headers = {};
  for (const [name, value] of response.headers) {
    if (name.toLowerCase() !== 'set-cookie') headers[name] = value;
  }
  const cookies = readSetCookies(response.headers);
  if (cookies.length) {
    const values = localHttp ? cookies.map(translateSetCookie) : cookies;
    headers['set-cookie'] = values.length === 1 ? values[0] : values;
  }
  const body = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, headers);
  res.end(body);
}

export function createLocalAccount({ dataDir, localHttp = false, setupToken } = {}) {
  if (!dataDir || typeof dataDir !== 'string') throw new Error('Local account directory is required.');
  const state = initialize(dataDir, setupToken);
  const env = {
    DASHBOARD_KV: new DiskKV(state.paths.state, state.entries),
    DASHBOARD_SESSION_SECRET: state.settings.sessionSecret,
    DASHBOARD_SETUP_HASH: state.settings.setupHash,
  };
  const mode = Boolean(localHttp);

  // The Pages handler is stateless but reads and writes KV around awaits.
  // Running one local request at a time keeps setup and vault revisions atomic.
  let queue = Promise.resolve();
  const serialize = task => {
    const run = queue.then(task);
    queue = run.then(() => {}, () => {});
    return run;
  };

  return {
    dataDir: state.dir,
    localHttp: mode,
    setupTokenFile: state.paths.token,
    async handle(req, res) {
      const url = requestUrl(req, mode);
      if (!url) {
        sendJson(res, 400, { message: '请求格式无效。' });
        return;
      }
      const body = await readBody(req, res);
      if (body === null) return;
      let request;
      try {
        request = new Request(url, {
          method: req.method,
          headers: requestHeaders(req, mode),
          ...(body === undefined ? {} : { body }),
        });
      } catch {
        sendJson(res, 400, { message: '请求格式无效。' });
        return;
      }
      let response;
      try {
        response = await serialize(() => handleAccount(request, env));
      } catch {
        sendJson(res, 503, { message: '本地账号操作暂时失败，请稍后重试。' });
        return;
      }
      try {
        await sendResponse(res, response, mode);
      } catch {
        if (res.headersSent) res.destroy();
        else sendJson(res, 503, { message: '本地账号操作暂时失败，请稍后重试。' });
      }
    },
  };
}
