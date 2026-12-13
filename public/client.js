// Direct browser-to-daemon connection store. There is no dashboard account,
// password, proxy or server-side vault: the browser keeps the service origin
// and management key, and talks to the selected daemon itself.
export const sessionStorageKey = 'visionsy.direct.session.v1';
export const rememberedStorageKey = 'visionsy.direct.remembered.v1';

const TOKEN_RE = /^vsy_[a-f0-9]{12}\.[a-f0-9]{64}$/;

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
}

function storageSlot(storage) {
  try {
    const probe = '__visionsy_storage_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return { storage, available: true };
  } catch {
    return { storage, available: false };
  }
}

function browserStorage(name) {
  try {
    const storage = globalThis[name];
    return storage ? storageSlot(storage) : { storage: memoryStorage(), available: false };
  } catch {
    return { storage: memoryStorage(), available: false };
  }
}

function readJson(storage, key) {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value && value.v === 1 ? value : null;
  } catch {
    return null;
  }
}

function removeKey(storage, key) {
  try { storage.removeItem(key); } catch { /* storage may be unavailable */ }
}

function parseOrigin(value) {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error('请填写媒体服务地址。');
  if (!/^https?:\/\//i.test(raw)) throw new Error('服务地址必须以 http:// 或 https:// 开头。');
  if (/[?#]/.test(raw)) throw new Error('服务地址不能包含查询参数或锚点。');
  if (raw.includes('\\')) throw new Error('服务地址格式无效。');
  const afterScheme = raw.slice(raw.indexOf('://') + 3);
  const slash = afterScheme.indexOf('/');
  if (slash !== -1 && slash !== afterScheme.length - 1) throw new Error('服务地址只能填写 origin，不要包含路径。');
  let parsed;
  try { parsed = new URL(raw); } catch { throw new Error('服务地址格式无效，请填写 http(s)://主机:端口。'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('服务地址只支持 HTTP 或 HTTPS。');
  if (parsed.username || parsed.password) throw new Error('服务地址不能包含账号或密码。');
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) throw new Error('服务地址只能填写 origin，不要包含路径、查询参数或锚点。');
  if (!parsed.hostname) throw new Error('服务地址缺少主机名。');
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (host.length > 253) throw new Error('服务地址的主机名过长。');
  if (/^(0\.0\.0\.0|169\.254\.|fe80:)/i.test(host)) throw new Error('请填写浏览器可访问的媒体服务地址。');
  if (parsed.port === '0') throw new Error('端口应为 1–65535。');
  return parsed;
}

function storedOrigin(record) {
  try { return parseOrigin(record?.url || record?.baseUrl).origin; } catch { return ''; }
}

function normalizeRecord(record) {
  const parsed = parseOrigin(record.url || record.baseUrl);
  const protocol = parsed.protocol.slice(0, -1);
  const fallback = parsed.host || parsed.hostname;
  const name = String(record.name || fallback).trim().slice(0, 80) || fallback;
  return {
    id: String(record.id),
    name,
    url: parsed.origin,
    baseUrl: parsed.origin,
    protocol,
    host: parsed.hostname,
    port: Number(parsed.port || (protocol === 'https' ? 443 : 80)),
    token: String(record.token ?? ''),
    remember: Boolean(record.remember),
  };
}

function isStoredConnection(record) {
  if (!record || typeof record !== 'object') return false;
  if (typeof record.id !== 'string' || !record.id) return false;
  if (typeof record.token !== 'string') return false;
  try { parseOrigin(record.url || record.baseUrl); return true; } catch { return false; }
}

function sanitize(record) {
  const { token, ...rest } = record;
  return { ...rest, has_token: Boolean(token) };
}

function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Validate an origin-only service address and its management key. */
export function validateConnection(data, previous) {
  const parsed = parseOrigin(data?.url ?? data?.baseUrl);
  const name = String(data?.name ?? '').trim();
  if (name.length > 80) throw new Error('连接名称不能超过 80 个字符。');
  let token = String(data?.token ?? '').trim();
  if (!token) {
    if (!previous) throw new Error('请填写媒体服务的管理密钥。');
    if (storedOrigin(previous) !== parsed.origin) throw new Error('服务地址已更改，请重新填写管理密钥。');
    token = String(previous.token ?? '');
  }
  if (!TOKEN_RE.test(token)) throw new Error('管理密钥格式无效，请填写媒体服务生成的完整密钥。');
  const protocol = parsed.protocol.slice(0, -1);
  return {
    name: name || parsed.host || parsed.hostname,
    url: parsed.origin,
    baseUrl: parsed.origin,
    protocol,
    host: parsed.hostname,
    port: Number(parsed.port || (protocol === 'https' ? 443 : 80)),
    token,
  };
}

export class BrowserClient {
  constructor({ sessionStorage, localStorage, storage, fetchRemote, pageProtocol = globalThis.location?.protocol } = {}) {
    const session = storage
      ? storageSlot(storage)
      : sessionStorage
        ? storageSlot(sessionStorage)
        : browserStorage('sessionStorage');
    const local = storage
      ? session
      : localStorage
        ? storageSlot(localStorage)
        : browserStorage('localStorage');
    this.sessionStorage = session.storage;
    this.localStorage = local.storage;
    this.rememberingAvailable = local.available;
    this.fetchRemote = fetchRemote || ((...args) => globalThis.fetch(...args));
    this.pageProtocol = pageProtocol;
    this.sessionConnections = [];
    this.saved = [];
    this.activeId = null;
    this.#load();
  }

  #load() {
    const session = readJson(this.sessionStorage, sessionStorageKey);
    if (session && Array.isArray(session.connections)) {
      this.sessionConnections = session.connections.filter(isStoredConnection).map(normalizeRecord);
      this.activeId = this.sessionConnections.some(record => record.id === session.activeId) ? session.activeId : null;
    }
    const remembered = this.rememberingAvailable ? readJson(this.localStorage, rememberedStorageKey) : null;
    if (remembered && Array.isArray(remembered.connections)) {
      this.saved = remembered.connections.filter(isStoredConnection).map(record => normalizeRecord({ ...record, remember: true }));
    }
    // A session record only counts as remembered while it still exists in the
    // shared browser store; another tab may have forgotten it already.
    const savedIds = new Set(this.saved.map(record => record.id));
    for (const record of this.sessionConnections) record.remember = savedIds.has(record.id);
  }

  // Session connections are per-tab. Persisting them never touches the shared
  // remembered list, so an ordinary action cannot resurrect a key that another
  // tab has forgotten.
  #persistSession() {
    try {
      if (this.sessionConnections.length) {
        this.sessionStorage.setItem(sessionStorageKey, JSON.stringify({ v: 1, connections: this.sessionConnections, activeId: this.activeId }));
      } else {
        this.sessionStorage.removeItem(sessionStorageKey);
      }
    } catch {
      // The in-memory session still works; it simply will not survive reload.
    }
  }

  #readRemembered() {
    if (!this.rememberingAvailable) return [];
    const remembered = readJson(this.localStorage, rememberedStorageKey);
    if (!remembered || !Array.isArray(remembered.connections)) return [];
    return remembered.connections.filter(isStoredConnection).map(record => normalizeRecord({ ...record, remember: true }));
  }

  #writeRemembered(records) {
    if (!this.rememberingAvailable) return false;
    try {
      if (records.length) {
        this.localStorage.setItem(rememberedStorageKey, JSON.stringify({ v: 1, connections: records }));
      } else {
        this.localStorage.removeItem(rememberedStorageKey);
      }
      return true;
    } catch {
      // Never claim a connection is remembered when the browser refused to
      // store it (private mode, disabled storage, quota, ...).
      this.rememberingAvailable = false;
      for (const record of this.sessionConnections) record.remember = false;
      return false;
    }
  }

  // Apply exactly one explicit change to the shared remembered list. Re-read
  // storage first so other records, including forgets made in other tabs, are
  // preserved instead of being overwritten by this tab's older snapshot.
  #updateRemembered(id, record) {
    const next = this.#readRemembered().filter(item => item.id !== id);
    if (record && record.remember) next.push({ ...record, remember: true });
    const saved = this.#writeRemembered(next);
    this.saved = saved ? next : [];
    return saved;
  }

  #clearRemembered() {
    this.#writeRemembered([]);
    this.saved = [];
    for (const record of this.sessionConnections) record.remember = false;
  }

  // Refresh the in-memory view used for reporting. This is read-only for the
  // shared store, so it can surface a forget performed by another tab without
  // ever writing a stale snapshot back.
  #syncRemembered() {
    this.saved = this.rememberingAvailable ? this.#readRemembered() : [];
    const savedIds = new Set(this.saved.map(record => record.id));
    for (const record of this.sessionConnections) record.remember = savedIds.has(record.id);
    return this.saved;
  }

  session() {
    const remembered = this.#syncRemembered();
    const current = this.find(this.activeId);
    return {
      authenticated: Boolean(current),
      connected: Boolean(current),
      setup_required: false,
      name: current?.name || null,
      remembered: remembered.length,
    };
  }

  connections() {
    const remembered = this.#syncRemembered();
    return {
      data: this.sessionConnections.map(sanitize),
      active_id: this.sessionConnections.some(record => record.id === this.activeId) ? this.activeId : null,
      remembered: remembered.length,
    };
  }

  savedConnections() {
    return { data: this.#syncRemembered().map(sanitize) };
  }

  find(id) {
    return this.sessionConnections.find(record => record.id === id) || this.saved.find(record => record.id === id) || null;
  }

  connection(id) {
    const record = this.find(id);
    if (!record) throw new Error('未找到已保存的媒体服务连接。');
    return record;
  }

  candidate(data, previous) {
    return validateConnection(data, previous === undefined ? (data?.id ? this.find(data.id) : null) : previous);
  }

  async test(data) {
    return this.probe(this.candidate(data));
  }

  async connect(data) {
    const previous = data?.id ? this.find(data.id) : null;
    const connection = this.candidate(data, previous);
    const rememberChanged = data?.remember !== undefined;
    const requestedRemember = rememberChanged
      ? data.remember === true || data.remember === 'on' || data.remember === 1 || data.remember === '1'
      : Boolean(previous?.remember);
    const info = await this.probe(connection);
    const record = { ...connection, id: previous?.id || newId(), remember: false };
    const index = this.sessionConnections.findIndex(item => item.id === record.id);
    if (index < 0) this.sessionConnections.push(record); else this.sessionConnections[index] = record;
    this.activeId = record.id;
    let remembered = false;
    if (rememberChanged) {
      if (requestedRemember) {
        remembered = this.#updateRemembered(record.id, { ...record, remember: true });
      } else {
        // The user explicitly unchecked "remember": drop only this record.
        this.#updateRemembered(record.id, null);
      }
    } else {
      // No explicit remember choice: update the stored fields only while the
      // record is still remembered on disk. Never add it back after another
      // tab has forgotten it.
      const stored = this.#readRemembered();
      if (stored.some(item => item.id === record.id)) {
        remembered = this.#updateRemembered(record.id, { ...record, remember: true });
      } else {
        this.saved = stored;
        remembered = false;
      }
    }
    record.remember = remembered;
    this.#persistSession();
    return { connection: sanitize(record), info };
  }

  async useSaved(id) {
    const record = this.connection(id);
    const info = await this.probe(record);
    const index = this.sessionConnections.findIndex(item => item.id === id);
    if (index < 0) this.sessionConnections.push({ ...record });
    this.activeId = id;
    this.#persistSession();
    return { connection: sanitize(record), info };
  }

  async activate(id) {
    const record = this.connection(id);
    const info = await this.probe(record);
    if (!this.sessionConnections.some(item => item.id === id)) this.sessionConnections.push({ ...record });
    this.activeId = id;
    this.#persistSession();
    return info;
  }

  deleteConnection(id) {
    this.sessionConnections = this.sessionConnections.filter(record => record.id !== id);
    if (this.activeId === id) this.activeId = this.sessionConnections[0]?.id || null;
    this.#updateRemembered(id, null);
    this.#persistSession();
    return this.connections();
  }

  deleteSaved(id) {
    const current = this.sessionConnections.find(record => record.id === id);
    if (current) current.remember = false;
    this.#updateRemembered(id, null);
    this.#persistSession();
    return this.savedConnections();
  }

  forgetSaved() {
    this.#clearRemembered();
    this.#persistSession();
    return this.savedConnections();
  }

  disconnect() {
    this.sessionConnections = [];
    this.activeId = null;
    removeKey(this.sessionStorage, sessionStorageKey);
  }

  lock() { this.disconnect(); }

  assertConnected() {
    if (!this.find(this.activeId)) throw new Error('请先连接媒体服务。');
  }

  assertUnlocked() { this.assertConnected(); }

  async request(connection, path, method = 'GET', data, download = false) {
    if (!connection) throw new Error('请先连接媒体服务。');
    if (!/^(info|overview|mail(?:\/test)?|users(?:\/\d+(?:\/reset-password)?)?|groups(?:\/\d+)?|sources(?:\/\d+(?:\/(?:scan|verify))?)?|galleries(?:\/\d+(?:\/(?:scan|retry-derivatives))?)?|resources(?:\/\d+(?:\/retry-derivatives)?)?|tasks(?:\/[a-f0-9-]{36}\/(?:retry|forget))?|worker\/restart|audit|backups(?:\/[a-f0-9-]{36}(?:\/download)?)?)(?:\?[^#]*)?$/.test(path)) throw new Error('管理接口不存在。');
    if (this.pageProtocol === 'https:' && connection.protocol !== 'https') throw new Error('当前面板使用 HTTPS，请为媒体服务配置 HTTPS，或在本机测试时使用 HTTP 面板。');
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), download ? 3600000 : 30000);
    try {
      const response = await this.fetchRemote(`${connection.baseUrl}/api/management/v1/${path}`, {
        method, mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal,
        headers: { Accept: 'application/json', Authorization: `Bearer ${connection.token}`, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      if (download && response.ok) return { blob: await response.blob(), disposition: response.headers.get('content-disposition') };
      let result;
      try { result = await response.json(); } catch { throw new Error('媒体服务未返回有效的管理 API 响应，请检查地址。'); }
      if (!response.ok) throw new Error(response.status >= 500 ? '媒体服务处理失败，请检查服务状态。' : (result.errors ? Object.values(result.errors).flat().join('；') : result.message) || `请求失败（${response.status}）`);
      return result;
    } catch (error) {
      if (error.name === 'TypeError' || error.name === 'AbortError') throw new Error('浏览器无法连接媒体服务，请检查地址、端口、HTTPS 证书、允许的面板来源及浏览器本地网络权限。');
      throw error;
    } finally { clearTimeout(timer); }
  }

  async probe(connection) {
    const started = Date.now(), info = await this.request(connection, 'info');
    if (info.product !== 'visionsy-daemon' || info.api_version !== 1) throw new Error('媒体服务的管理 API 版本与此控制台不兼容。');
    return { ...info, latency_ms: Date.now() - started };
  }

  async api(path, method = 'GET', data = {}) {
    if (path === '/api/session') return this.session();
    if (path === '/api/logout') { this.disconnect(); return { ok: true }; }
    if (path === '/api/setup' || path === '/api/login' || path === '/api/password') throw new Error('控制台账号已移除，请直接连接媒体服务。');
    if (path === '/api/connections') {
      if (method === 'GET') return this.connections();
      await this.connect(data);
      return this.connections();
    }
    if (path === '/api/connections/test') return this.test(data);
    if (path === '/api/connections/forget') { this.forgetSaved(); return this.savedConnections(); }
    const match = /^\/api\/connections\/([a-f0-9-]{36})(?:\/(activate|test))?$/.exec(path);
    if (match) {
      const record = this.find(match[1]);
      if (!record) throw new Error('未找到已保存的媒体服务连接。');
      if (match[2] === 'test') return this.probe(record);
      if (match[2] === 'activate') return this.activate(match[1]);
      if (method === 'DELETE') return this.deleteConnection(match[1]);
      throw new Error('操作不存在。');
    }
    throw new Error('操作不存在。');
  }

  async remote(id, path, method = 'GET', data) {
    this.assertConnected();
    return this.request(this.connection(id), path, method, data);
  }

  async download(id, backupId) {
    this.assertConnected();
    const { blob, disposition } = await this.request(this.connection(id), `backups/${backupId}/download`, 'GET', undefined, true);
    const filename = /filename="?([^";]+)"?/i.exec(disposition || '')?.[1] || 'visionsy-backup.sql.gz';
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = filename.replace(/[\\/\x00-\x1f]/g, '_');
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}
