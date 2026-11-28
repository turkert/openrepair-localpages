// Setup, sign-in, roles, sessions and API keys over HTTP. Runs on Node and against wrangler dev.
const test = require('node:test');
const assert = require('node:assert');
const { startServer, client, adminClient, ADMIN } = require('./helpers');

let srv; let admin;
test.before(async () => { srv = await startServer(); admin = await adminClient(srv.base); });
test.after(() => srv.close());
const uniq = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

test('setup creates the first admin once and then closes', async () => {
  const s = await admin.call('GET', '/api/status');
  assert.equal(s.body.setup_required, false);
  const again = await client(srv.base).call('POST', '/api/setup', { name: 'Intruder', email: `x${uniq()}@example.com`, password: 'longenough1' });
  assert.equal(again.status, 403);
  const me = await admin.call('GET', '/api/me');
  assert.equal(me.body.role, 'admin');
  assert.equal(me.body.email, ADMIN.email);
  assert.equal(me.body.password_hash, undefined);
});

test('session cookie is HttpOnly and SameSite', async () => {
  const c = client(srv.base);
  const r = await c.call('POST', '/api/login', { email: ADMIN.email, password: ADMIN.password });
  assert.equal(r.status, 200);
  const sc = r.headers.get('set-cookie');
  assert.match(sc, /orlp_session=/);
  assert.match(sc, /HttpOnly/);
  assert.match(sc, /SameSite=Lax/);
});

test('wrong password is refused, then throttled', async () => {
  const c = client(srv.base);
  const email = `nobody${uniq()}@example.com`;
  for (let i = 0; i < 10; i++) assert.equal((await c.call('POST', '/api/login', { email, password: 'wrong-password' })).status, 401);
  assert.equal((await c.call('POST', '/api/login', { email, password: 'wrong-password' })).status, 429);
});

test('roles: editors read, managers change settings, admins manage users', async () => {
  const pw = 'editor-password-1';
  const editorEmail = `editor${uniq()}@example.com`;
  const managerEmail = `manager${uniq()}@example.com`;
  const e = await admin.call('POST', '/api/users', { name: 'Ed', email: editorEmail, password: pw, role: 'editor' });
  assert.equal(e.status, 200);
  assert.equal((await admin.call('POST', '/api/users', { name: 'Mo', email: managerEmail, password: pw, role: 'manager' })).status, 200);
  assert.equal((await admin.call('POST', '/api/users', { name: 'Dup', email: editorEmail, password: pw })).status, 400);
  assert.equal((await admin.call('POST', '/api/users', { name: 'Bad', email: `b${uniq()}@example.com`, password: pw, role: 'owner' })).status, 400);
  assert.equal((await admin.call('POST', '/api/users', { name: 'Short', email: `s${uniq()}@example.com`, password: 'short' })).status, 400);

  const editor = client(srv.base);
  assert.equal((await editor.call('POST', '/api/login', { email: editorEmail, password: pw })).status, 200);
  assert.equal((await editor.call('GET', '/api/settings')).status, 200);
  assert.equal((await editor.call('PUT', '/api/settings', { site_name: 'Nope' })).status, 403);
  assert.equal((await editor.call('GET', '/api/users')).status, 403);
  assert.equal((await editor.call('POST', '/api/api-keys', { name: 'x' })).status, 403);

  const manager = client(srv.base);
  assert.equal((await manager.call('POST', '/api/login', { email: managerEmail, password: pw })).status, 200);
  assert.equal((await manager.call('PUT', '/api/settings', { site_name: 'Test Phone Repair' })).status, 200);
  assert.equal((await manager.call('GET', '/api/users')).status, 403);

  // Changing a role signs that user out everywhere.
  assert.equal((await admin.call('PUT', `/api/users/${e.body.id}`, { role: 'manager' })).status, 200);
  assert.equal((await editor.call('GET', '/api/me')).status, 401);
});

test('the last active admin cannot be demoted or deactivated', async () => {
  const users = (await admin.call('GET', '/api/users')).body;
  const admins = users.filter((u) => u.role === 'admin' && u.active);
  if (admins.length !== 1) return; // another test file added an admin on a shared TEST_URL
  assert.equal((await admin.call('PUT', `/api/users/${admins[0].id}`, { role: 'editor' })).status, 400);
  assert.equal((await admin.call('PUT', `/api/users/${admins[0].id}`, { active: false })).status, 400);
});

test('signing out ends the session', async () => {
  const c = client(srv.base);
  const email = `out${uniq()}@example.com`;
  await admin.call('POST', '/api/users', { name: 'Out', email, password: 'sign-out-pass' });
  await c.call('POST', '/api/login', { email, password: 'sign-out-pass' });
  const saved = c.cookie;
  assert.equal((await c.call('POST', '/api/logout', {})).status, 200);
  c.cookie = saved; // an old copy of the cookie must not work either
  assert.equal((await c.call('GET', '/api/me')).status, 401);
});

test('API keys: shown once, stored as a hash, manager rights, can be revoked', async () => {
  const made = await admin.call('POST', '/api/api-keys', { name: 'Test integration' });
  assert.equal(made.status, 200);
  assert.match(made.body.key, /^orlp_[A-Za-z0-9_-]{32}$/);
  const list = (await admin.call('GET', '/api/api-keys')).body;
  const row = list.find((k) => k.id === made.body.id);
  assert.ok(row);
  assert.equal(row.key, undefined);
  assert.equal(row.key_hash, undefined);
  assert.ok(made.body.key.startsWith(row.prefix));

  const bearer = (method, url, body) => fetch(srv.base + url, { method, headers: { Authorization: `Bearer ${made.body.key}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const me = await (await bearer('GET', '/api/me')).json();
  assert.equal(me.role, 'manager');
  assert.equal((await bearer('PUT', '/api/settings', { site_name: 'Test Phone Repair' })).status, 200); // no Origin needed with a key
  assert.equal((await bearer('GET', '/api/users')).status, 403);
  assert.equal((await bearer('POST', '/api/api-keys', { name: 'escalate' })).status, 403);

  assert.equal((await admin.call('DELETE', `/api/api-keys/${made.body.id}`)).status, 200);
  assert.equal((await bearer('GET', '/api/me')).status, 401);
  assert.equal((await fetch(srv.base + '/api/me', { headers: { Authorization: 'Bearer orlp_madeup' } })).status, 401);
});

test('cross-site writes with a cookie are blocked', async () => {
  const r = await admin.call('PUT', '/api/settings', { site_name: 'Hijacked' }, { Origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  const login = await client(srv.base).call('POST', '/api/login', { email: ADMIN.email, password: ADMIN.password }, { Origin: 'https://evil.example' });
  assert.equal(login.status, 403);
});

test('settings use an allow list and the audit log records changes', async () => {
  const bad = await admin.call('PUT', '/api/settings', { parts_supplier: 'Other' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Unknown setting/);
  assert.equal((await admin.call('PUT', '/api/settings', { timezone: 'Not/AZone' })).status, 400);
  const ok = await admin.call('PUT', '/api/settings', { timezone: 'Europe/Istanbul' });
  assert.equal(ok.body.timezone, 'Europe/Istanbul');
  const log = (await admin.call('GET', '/api/audit-log')).body;
  assert.ok(log.some((l) => l.action === 'settings.update'));
  assert.ok(log.some((l) => l.action === 'setup'));
});

test('bad requests get plain errors', async () => {
  const r = await fetch(srv.base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: srv.base }, body: '{not json' });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'Invalid JSON');
  assert.equal((await admin.call('POST', '/api/login', [1, 2])).status, 400);
  assert.equal((await admin.call('DELETE', '/api/users/1')).status, 405);
});
