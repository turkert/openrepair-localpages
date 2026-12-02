// Database layer, the same shape as OpenRepairPOS. The app talks to SQLite through a tiny driver,
// so one set of queries runs on Node.js (src/drivers/node.js, node:sqlite) and on Cloudflare
// (src/drivers/durable.js, Durable Object SQLite). A driver provides all, get, run, exec and transaction.
let driver = null;
function setDriver(d) { driver = d; }
function need() { if (!driver) throw new Error('Database driver not set'); return driver; }
function hasDriver() { return !!driver; }

// SQLite cannot bind undefined or booleans; normalise once here for every driver.
const norm = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
const all = (sql, ...p) => need().all(sql, norm(p));
const get = (sql, ...p) => need().get(sql, norm(p));
const run = (sql, ...p) => need().run(sql, norm(p));
const tx = (fn) => need().transaction(fn);

// Each migration runs once, in order. Add new ones at the end; never edit old ones,
// because a shop's database already holds the result of every migration it has run.
// There is no table, column or settings key for the parts supplier: it lives in src/parts-supplier.js only.
const MIGRATIONS = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'editor', active INTEGER NOT NULL DEFAULT 1,
    session_version INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE api_keys (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE,
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, last_used_at TEXT);
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY, actor TEXT, action TEXT NOT NULL, detail TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX idx_audit_created ON audit_log(created_at);
  `,
  // 2: shop data. Every page is planned from these rows; the app never fills them in itself.
  `
  CREATE TABLE shop (
    id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT, phone TEXT, email TEXT, about TEXT, year_opened INTEGER,
    payment_methods TEXT, warranty_terms TEXT, languages TEXT, service_area_only INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE locations (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, street TEXT, locality TEXT, region TEXT,
    postal_code TEXT, country TEXT, latitude REAL, longitude REAL, phone TEXT, hours TEXT NOT NULL DEFAULT '[]',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE areas (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'city',
    location_id INTEGER REFERENCES locations(id), service_modes TEXT NOT NULL DEFAULT '', travel_note TEXT,
    landmark_note TEXT, days_served TEXT, local_text TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE brands (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE devices (
    id INTEGER PRIMARY KEY, brand_id INTEGER NOT NULL REFERENCES brands(id), name TEXT NOT NULL, family TEXT,
    slug TEXT NOT NULL UNIQUE, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE repair_types (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, description TEXT, symptoms TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE offers (
    id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES devices(id),
    repair_type_id INTEGER NOT NULL REFERENCES repair_types(id), location_id INTEGER REFERENCES locations(id),
    price_type TEXT NOT NULL CHECK (price_type IN ('fixed', 'from', 'quote')), price_cents INTEGER, currency TEXT,
    turnaround TEXT, warranty TEXT, part_grade TEXT, in_stock INTEGER NOT NULL DEFAULT 1, confirmed_on TEXT,
    source TEXT NOT NULL DEFAULT 'manual', created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    CHECK ((price_type = 'quote') = (price_cents IS NULL)));
  CREATE UNIQUE INDEX idx_offers_unique ON offers(device_id, repair_type_id, IFNULL(location_id, 0));
  CREATE INDEX idx_offers_repair ON offers(repair_type_id);
  CREATE INDEX idx_devices_brand ON devices(brand_id);
  CREATE TABLE faqs (
    id INTEGER PRIMARY KEY, scope TEXT NOT NULL DEFAULT 'shop', scope_id INTEGER, question TEXT NOT NULL, answer TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX idx_faqs_scope ON faqs(scope, scope_id);
  `,
  // 3: the page plan. One row per page the shop's data supports, keyed by the records it is built from,
  // so a renamed device keeps its page (and its status) and only the path moves. Old paths go to redirects.
  `
  CREATE TABLE pages (
    id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, type TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
    brand_id INTEGER, device_id INTEGER, repair_type_id INTEGER, offer_id INTEGER, area_id INTEGER, location_id INTEGER,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'blocked', 'ready', 'scheduled', 'published', 'unpublished')),
    noindex INTEGER NOT NULL DEFAULT 0, first_published_at TEXT, published_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX idx_pages_type ON pages(type);
  CREATE TABLE redirects (
    from_path TEXT PRIMARY KEY, to_path TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    CHECK (from_path <> to_path));
  CREATE INDEX idx_redirects_to ON redirects(to_path);
  `,
  // 4: rendered public pages, so a visit does not render the page again. Keyed by site address and path;
  // cleared whenever shop data or settings change, and ignored when the app or theme version differs.
  `
  CREATE TABLE render_cache (
    key TEXT PRIMARY KEY, version TEXT NOT NULL, html TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `,
  // 5: quality check results per page (src/quality.js): pass, warn or block, plus the to-do list as JSON.
  `
  ALTER TABLE pages ADD COLUMN check_level TEXT CHECK (check_level IN ('pass', 'warn', 'block'));
  ALTER TABLE pages ADD COLUMN check_json TEXT;
  ALTER TABLE pages ADD COLUMN checked_at TEXT;
  `,
];

function migrate() {
  const d = need();
  d.exec('CREATE TABLE IF NOT EXISTS _migrations (id INTEGER PRIMARY KEY)');
  const done = new Set(all('SELECT id FROM _migrations').map((r) => r.id));
  MIGRATIONS.forEach((sql, i) => {
    if (done.has(i + 1)) return;
    tx(() => {
      d.exec(sql);
      run('INSERT INTO _migrations (id) VALUES (?)', i + 1);
    });
  });
}

// Used by the health check: every migration this version knows about has run.
function schemaStatus() {
  const applied = get('SELECT COUNT(*) AS n FROM _migrations').n;
  return { applied, expected: MIGRATIONS.length, ok: applied === MIGRATIONS.length };
}

// Internal values (the session secret) that must never be exposed through settings.
function kvGet(key) { return get('SELECT value FROM kv WHERE key = ?', key)?.value; }
function kvSet(key, value) { run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value); }

// Rendered pages and quality checks depend on all shop data and settings, so any change clears the
// whole cache and marks the checks for a fresh run.
function clearRenderCache() {
  run('DELETE FROM render_cache');
  kvSet('quality_stale', '1');
}

function audit(actor, action, detail = '') {
  run('INSERT INTO audit_log (actor, action, detail) VALUES (?, ?, ?)', actor || '', action, String(detail).slice(0, 500));
}

module.exports = { setDriver, hasDriver, migrate, schemaStatus, tx, all, get, run, kvGet, kvSet, audit, clearRenderCache, MIGRATIONS };
