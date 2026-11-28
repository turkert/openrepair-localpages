// Database layer, migrations and settings allow list, on an in-memory SQLite database.
const test = require('node:test');
const assert = require('node:assert');
const db = require('../src/db');
const { nodeDriver } = require('../src/drivers/node');

db.setDriver(nodeDriver(':memory:'));
db.migrate();
const settings = require('../src/settings');
const auth = require('../src/auth');

test('migrations run once and the health check sees them', () => {
  db.migrate(); // second run must be a no-op
  const s = db.schemaStatus();
  assert.deepEqual(s, { applied: db.MIGRATIONS.length, expected: db.MIGRATIONS.length, ok: true });
  const { databaseCheck } = require('../src/health');
  assert.equal(databaseCheck().ok, true);
});

test('no table or column for a parts supplier exists in the schema', () => {
  const sql = db.MIGRATIONS.join('\n').toLowerCase();
  assert.doesNotMatch(sql, /supplier|parts4cells|vendor/);
});

test('transactions roll back on error, including nested ones', () => {
  assert.throws(() => db.tx(() => {
    db.run("INSERT INTO settings (key, value) VALUES ('site_name', 'A')");
    db.tx(() => db.run("INSERT INTO audit_log (action) VALUES ('nested')"));
    throw new Error('stop');
  }), /stop/);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM settings WHERE key = 'site_name'").n, 0);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'nested'").n, 0);
});

test('settings allow list has no key that could name, hide or switch a parts supplier', () => {
  for (const k of settings.KEYS) assert.doesNotMatch(k, /supplier|parts|p4c|vendor|partner|footer|mention|credit/i, k);
  assert.ok(Object.isFrozen(settings.KEYS));
  assert.throws(() => settings.updateSettings({ supplier: 'x' }), /Unknown setting/);
  assert.throws(() => settings.updateSettings({ site_name: 'x'.repeat(101) }), /too long/);
  assert.equal(settings.updateSettings({ site_name: '  Corner Phone Fix ' }).site_name, 'Corner Phone Fix');
});

test('passwords are hashed with PBKDF2 and checked in constant time', () => {
  const h = auth.hashPassword('a good password');
  assert.match(h, /^pbkdf2\$\d+\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.equal(auth.checkPassword('a good password', h), true);
  assert.equal(auth.checkPassword('a bad password', h), false);
  assert.equal(auth.checkPassword('x', 'not-a-hash'), false);
});

test('session tokens: tamper, expiry and version checks', () => {
  const u = auth.saveUser({ name: 'Ada', email: 'ada@example.com', password: 'password-123', role: 'admin' });
  const t = auth.makeSession(u.id);
  assert.equal(auth.readSession(t).id, u.id);
  const [id, v, exp, sig] = t.split('.');
  assert.equal(auth.readSession(`${id}.${v}.${Number(exp) + 1}.${sig}`), null, 'changed expiry');
  assert.equal(auth.readSession(`${id}.${Number(v) + 1}.${exp}.${sig}`), null, 'changed version');
  assert.equal(auth.readSession(`${id}.${v}.${exp}`), null, 'missing signature');
  auth.endSessions(u.id);
  assert.equal(auth.readSession(t), null, 'ended');
  assert.equal(db.kvGet('session_secret').length, 64);
  assert.equal(settings.KEYS.includes('session_secret'), false);
});
