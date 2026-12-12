// Pure URL-hash state for dashboard browsing. No DOM, storage or network access.
// Only known pages and filters are accepted so the hash never becomes a place
// for credentials, tokens or arbitrary application state.

export const MAX_PAGE = 1_000_000;
export const DEFAULT_PAGE = 'overview';

// The final `page` key is always emitted last and omitted for page 1.
const PAGE_FILTERS = Object.freeze({
  resources: Object.freeze(['q', 'tag', 'type', 'status', 'gallery_id', 'derivative_status', 'page']),
  galleries: Object.freeze(['q', 'tag', 'source_id', 'page']),
  users: Object.freeze(['q', 'role', 'status', 'page']),
  audit: Object.freeze(['action', 'actor', 'page']),
  backups: Object.freeze(['page']),
});

const KNOWN_PAGES = new Set([
  'overview', 'users', 'groups', 'sources', 'galleries', 'resources', 'tasks',
  'audit', 'backups', 'mail', 'connections', 'settings',
]);

function pageNumber(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) return 1;
  const number = Number(text);
  return Number.isSafeInteger(number) && number >= 1 && number <= MAX_PAGE ? number : 1;
}

function pageName(value) {
  const name = String(value ?? '');
  return name.startsWith('#') ? name.slice(1) : name;
}

function normalizeValue(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

/** Parse a location hash into a known page and its allowlisted filters. */
export function parseHash(hash = '') {
  let raw = String(hash ?? '');
  if (raw.startsWith('#')) raw = raw.slice(1);
  const queryAt = raw.indexOf('?');
  const rawPage = queryAt === -1 ? raw : raw.slice(0, queryAt);
  const query = queryAt === -1 ? '' : raw.slice(queryAt + 1);
  const page = KNOWN_PAGES.has(rawPage) ? rawPage : DEFAULT_PAGE;
  const allowed = PAGE_FILTERS[page];
  if (!allowed) return { page, filters: {} };

  const params = new URLSearchParams(query);
  const filters = {};
  for (const key of allowed) {
    if (key === 'page') {
      const number = pageNumber(params.get('page'));
      if (number > 1) filters.page = number;
      continue;
    }
    if (!params.has(key)) continue;
    const value = normalizeValue(params.get(key));
    if (value.trim() === '') continue;
    filters[key] = value;
  }
  return { page, filters };
}

/** Serialize a page and its allowlisted filters into a canonical location hash. */
export function serializeHash(page, filters = {}) {
  const name = pageName(page);
  const known = KNOWN_PAGES.has(name) ? name : DEFAULT_PAGE;
  const allowed = PAGE_FILTERS[known];
  if (!allowed) return `#${known}`;

  const source = filters && typeof filters === 'object' ? filters : {};
  const params = new URLSearchParams();
  for (const key of allowed) {
    if (key === 'page') {
      const number = pageNumber(source.page);
      if (number > 1) params.set('page', String(number));
      continue;
    }
    const value = normalizeValue(source[key]);
    if (value.trim() === '') continue;
    params.set(key, value);
  }
  const query = params.toString();
  return query ? `#${known}?${query}` : `#${known}`;
}
