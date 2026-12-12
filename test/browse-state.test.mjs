import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PAGE, MAX_PAGE, parseHash, serializeHash } from '../public/browse-state.js';

test('plain hashes keep working and unknown pages fall back safely', () => {
  assert.deepEqual(parseHash('#resources'), { page: 'resources', filters: {} });
  assert.deepEqual(parseHash('resources'), { page: 'resources', filters: {} });
  assert.deepEqual(parseHash('#users'), { page: 'users', filters: {} });
  assert.deepEqual(parseHash('#audit'), { page: 'audit', filters: {} });
  assert.deepEqual(parseHash('#backups'), { page: 'backups', filters: {} });
  assert.deepEqual(parseHash(''), { page: DEFAULT_PAGE, filters: {} });
  assert.deepEqual(parseHash('#'), { page: DEFAULT_PAGE, filters: {} });
  assert.deepEqual(parseHash('#not-a-page'), { page: DEFAULT_PAGE, filters: {} });
  assert.deepEqual(parseHash('#not-a-page?q=secret&page=9'), { page: DEFAULT_PAGE, filters: {} });
  assert.deepEqual(parseHash('#..%2Fserver.mjs?q=x'), { page: DEFAULT_PAGE, filters: {} });
  assert.equal(serializeHash('not-a-page', { q: 'x' }), '#overview');
  assert.equal(serializeHash('#resources'), '#resources');
});

test('resources round-trip Chinese quotes, percent signs and URL delimiters', () => {
  const filters = {
    q: '春日 「限定」 100% a&b=c? #1',
    tag: '风光#精选+夜景/人像 "双引号" \'单引号\' 50%',
    type: 'video',
    status: 'archived',
    gallery_id: '42',
    derivative_status: 'ready',
    page: 2,
  };
  const hash = serializeHash('resources', filters);
  assert.match(hash, /^#resources\?/);
  assert.ok(!hash.includes(' '), 'spaces must be percent encoded');
  assert.ok(!hash.includes('#精选'), 'tag data cannot start a new fragment');
  assert.deepEqual(parseHash(hash), { page: 'resources', filters });
  assert.equal(serializeHash(parseHash(hash).page, parseHash(hash).filters), hash, 'canonical round-trip');
});

test('filter keys serialize in a stable documented order', () => {
  assert.equal(
    serializeHash('resources', { page: 2, type: 'video', tag: '风光', q: '春日' }),
    '#resources?q=%E6%98%A5%E6%97%A5&tag=%E9%A3%8E%E5%85%89&type=video&page=2',
  );
});

test('query and filter values round-trip through percent encoding', () => {
  const q = '标签：中文 / 100% & "引号"';
  const hash = serializeHash('galleries', { q, tag: '中文标签%25', source_id: '7', page: 3 });
  assert.deepEqual(parseHash(hash), {
    page: 'galleries',
    filters: { q, tag: '中文标签%25', source_id: '7', page: 3 },
  });
});

test('empty values are omitted and empty query is skipped', () => {
  assert.equal(serializeHash('resources', { q: '', tag: '', type: '', page: 1 }), '#resources');
  assert.equal(serializeHash('resources', { q: '   ', tag: '\t' }), '#resources');
  assert.deepEqual(parseHash('#resources?q=&tag=&type=&page=1'), { page: 'resources', filters: {} });
  assert.deepEqual(parseHash('#resources?q=%20%20'), { page: 'resources', filters: {} });
  assert.equal(serializeHash('overview', { q: 'anything', page: 4 }), '#overview');
  assert.equal(serializeHash('settings', { query: 'ignored' }), '#settings');
});

test('page is positive, bounded and normalized', () => {
  assert.deepEqual(parseHash('#resources?page=2'), { page: 'resources', filters: { page: 2 } });
  assert.deepEqual(parseHash('#resources?page=1'), { page: 'resources', filters: {} });
  assert.deepEqual(parseHash(`#resources?page=${MAX_PAGE}`), { page: 'resources', filters: { page: MAX_PAGE } });
  for (const value of ['0', '-1', '1.5', 'abc', '1e3', 'Infinity', 'NaN', String(MAX_PAGE + 1), '999999999999999999999']) {
    assert.deepEqual(parseHash(`#resources?page=${encodeURIComponent(value)}`), { page: 'resources', filters: {} }, value);
  }
  assert.equal(serializeHash('resources', { page: 0 }), '#resources');
  assert.equal(serializeHash('resources', { page: -4 }), '#resources');
  assert.equal(serializeHash('resources', { page: MAX_PAGE + 1 }), '#resources');
  assert.equal(serializeHash('resources', { page: '2' }), '#resources?page=2');
});

test('unknown filter keys are ignored, including on known pages', () => {
  assert.deepEqual(
    parseHash('#resources?q=猫&tag=精选&evil=1&page=2&token=secret'),
    { page: 'resources', filters: { q: '猫', tag: '精选', page: 2 } },
  );
  assert.deepEqual(
    parseHash('#users?role=system_admin&action=x&status=active&page=3&password=nope'),
    { page: 'users', filters: { role: 'system_admin', status: 'active', page: 3 } },
  );
  assert.equal(
    serializeHash('resources', { q: 'x', evil: '1', token: 'secret', page: 2 }),
    '#resources?q=x&page=2',
  );
  assert.deepEqual(
    parseHash('#backups?q=secret&action=x&page=4'),
    { page: 'backups', filters: { page: 4 } },
  );
});

test('allowlisted filters differ per paginated page', () => {
  assert.deepEqual(
    parseHash('#users?q=admin&role=system_admin&status=active&page=2'),
    { page: 'users', filters: { q: 'admin', role: 'system_admin', status: 'active', page: 2 } },
  );
  assert.deepEqual(
    parseHash('#galleries?q=活动&tag=校园&source_id=3&page=2'),
    { page: 'galleries', filters: { q: '活动', tag: '校园', source_id: '3', page: 2 } },
  );
  assert.deepEqual(
    parseHash('#audit?action=gallery.saved&actor=admin%40example.test&page=5'),
    { page: 'audit', filters: { action: 'gallery.saved', actor: 'admin@example.test', page: 5 } },
  );
  assert.deepEqual(
    parseHash('#galleries?type=video&status=archived&gallery_id=2'),
    { page: 'galleries', filters: {} },
  );
});

test('malformed percent encoding does not throw', () => {
  assert.doesNotThrow(() => parseHash('#resources?q=%E0%A4%A&tag=%ZZ&page=%'));
  assert.equal(parseHash('#resources?tag=%E0%A4%A').page, 'resources');
});
