// Page plan routes and redirects over HTTP: npm test, or TEST_URL=http://localhost:8787 npm test (wrangler dev).
const test = require('node:test');
const assert = require('node:assert');
const { startServer, adminClient, client } = require('./helpers');

let srv; let admin;
test.before(async () => { srv = await startServer(); admin = await adminClient(srv.base); });
test.after(() => srv.close());

const tag = Date.now().toString(36);

test('page plan routes need sign-in', async () => {
  const anon = client(srv.base);
  for (const p of ['/api/pages', '/api/pages/summary', '/api/redirects']) assert.equal((await anon.call('GET', p)).status, 401, p);
  assert.equal((await anon.call('POST', '/api/pages/sync', {})).status, 401);
});

test('pages follow the offers and a renamed device leaves a redirect', async () => {
  const b = (await admin.call('POST', '/api/brands', { name: `Nokia ${tag}` })).body;
  const d = (await admin.call('POST', '/api/devices', { brand_id: b.id, name: `G42 ${tag}` })).body;
  const r = (await admin.call('POST', '/api/repair-types', { name: `Charge port ${tag}` })).body;
  let pages = (await admin.call('GET', '/api/pages?type=device')).body;
  assert.ok(!pages.some((p) => p.device_id === d.id), 'no page before the shop offers a repair');

  const o = await admin.call('POST', '/api/offers', { device_id: d.id, repair_type_id: r.id, price_type: 'quote' });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  const path = `/${b.slug}/${d.slug}/${r.slug}/`;
  pages = (await admin.call('GET', '/api/pages?type=repair')).body;
  const page = pages.find((p) => p.path === path);
  assert.ok(page, `repair page at ${path}`);
  assert.equal(page.status, 'draft');
  assert.equal(page.label, `G42 ${tag} charge port ${tag}`);
  assert.equal((await admin.call('GET', `/api/pages/${page.id}`)).body.path, path);
  assert.equal((await admin.call('GET', '/api/pages/999999')).status, 404);

  await admin.call('PUT', `/api/devices/${d.id}`, { slug: `g42-5g-${tag}` });
  const moved = (await admin.call('GET', `/api/pages/${page.id}`)).body;
  assert.equal(moved.path, `/${b.slug}/g42-5g-${tag}/${r.slug}/`);
  const redirects = (await admin.call('GET', '/api/redirects')).body;
  assert.ok(redirects.some((x) => x.from_path === path && x.to_path === moved.path));
  // A draft is not public yet, so its old path is not redirected to it.
  const res = await fetch(srv.base + path, { redirect: 'manual' });
  assert.equal(res.status, 404);

  // On the local server the test can publish the page directly and check the 301.
  if (!process.env.TEST_URL) {
    require('../src/db').run("UPDATE pages SET status = 'published' WHERE id = ?", page.id);
    const live = await fetch(srv.base + path, { redirect: 'manual' });
    assert.equal(live.status, 301);
    assert.equal(live.headers.get('location'), moved.path);
  }

  const s = (await admin.call('GET', '/api/pages/summary')).body;
  assert.ok(s.total >= 5);
  assert.ok(Array.isArray(s.conflicts));
  const sync = await admin.call('POST', '/api/pages/sync', {});
  assert.equal(sync.status, 200);
  assert.equal(sync.body.added, 0);
});

test('a brand slug that the site uses itself is refused', async () => {
  const r = await admin.call('POST', '/api/brands', { name: 'Admin', slug: 'admin' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /used by the site itself/);
});
