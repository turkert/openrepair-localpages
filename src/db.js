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

function audit(actor, action, detail = '') {
  run('INSERT INTO audit_log (actor, action, detail) VALUES (?, ?, ?)', actor || '', action, String(detail).slice(0, 500));
}

module.exports = { setDriver, hasDriver, migrate, schemaStatus, tx, all, get, run, kvGet, kvSet, audit, MIGRATIONS };
