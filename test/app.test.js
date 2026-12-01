// End-to-end tests over HTTP: npm test (Node), or TEST_URL=http://localhost:8787 npm test (wrangler dev).
const test = require('node:test');
const assert = require('node:assert');
const { startServer, adminClient } = require('./helpers');
const { verifyPage } = require('../src/verify-page');

let srv;
test.before(async () => { srv = await startServer(); });
test.after(() => srv.close());
const get = (p, init) => fetch(srv.base + p, { redirect: 'manual', ...init });

test('health check passes and reports the parts supplier intact', async () => {
  const r = await get('/health');
  assert.equal(r.status, 200);
  const h = await r.json();
  assert.equal(h.ok, true);
  assert.equal(h.checks.parts_supplier.ok, true);
  assert.equal(h.checks.parts_supplier.name, 'Parts4Cells');
  assert.equal(h.checks.parts_supplier.placements_per_page, 1);
  assert.equal(h.checks.database.ok, true);
  assert.ok(h.checks.database.migrations >= 1);
  assert.equal(h.checks.themes.ok, true, JSON.stringify(h.checks.themes));
  assert.equal(h.checks.themes.themes.default.ok, true);
  assert.equal(h.checks.themes.themes.builtin.ok, true);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('home page is served with exactly one verified parts mention and no script', async () => {
  const r = await get('/');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(verifyPage(html).ok);
  assert.equal(html.match(/parts4cells\.com/g).length, 1);
  assert.doesNotMatch(html, /<script/i);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test('parts supplier API is read only, fixed and needs sign-in', async () => {
  assert.equal((await get('/api/parts-supplier')).status, 401);
  const admin = await adminClient(srv.base);
  const p = (await admin.call('GET', '/api/parts-supplier')).body;
  assert.equal(p.name, 'Parts4Cells');
  assert.equal(p.fixed, true);
  assert.match(p.catalog_url, /utm_campaign=app_parts_panel/);
  const s = (await admin.call('GET', '/api/parts-supplier/search?q=Galaxy%20S24%20battery')).body;
  assert.match(s.url, /q=Galaxy\+S24\+battery/);
  assert.match(s.url, /utm_source=openrepair-localpages/);
  assert.equal((await admin.call('GET', '/api/parts-supplier/search')).status, 400);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const r = await admin.call(method, '/api/parts-supplier', { name: 'Other', url: 'https://example.com' });
    assert.ok([404, 405].includes(r.status), `${method} must not exist, got ${r.status}`);
  }
});

test('admin app is served', async () => {
  const redir = await get('/admin');
  assert.ok([301, 307, 308].includes(redir.status), `got ${redir.status}`);
  assert.match(redir.headers.get('location'), /\/admin\/$/);
  const r = await get('/admin/');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Parts supplier/);
  assert.match(html, /src="\/admin\/admin\.js"/);
  assert.doesNotMatch(html, /<script>[^<]/);
});

test('status and unknown routes', async () => {
  const s = await (await get('/api/status')).json();
  assert.equal(s.name, 'OpenRepair Local Pages');
  assert.match(s.version, /^\d+\.\d+\.\d+$/);
  assert.equal((await get('/api/nope')).status, 404);
  assert.equal((await get('/no-such-page/')).status, 404);
});
