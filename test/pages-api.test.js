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
  assert.equal(page.status, 'blocked', 'a quote offer with no details fails the quality check');
  assert.equal(page.check.level, 'block');
  assert.ok(page.check.items.some((i) => i.rule === 'turnaround'));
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

test('the page preview shows a draft as the public would see it, noindex, with the parts mention', async () => {
  const b = (await admin.call('POST', '/api/brands', { name: `Fairphone ${tag}` })).body;
  const d = (await admin.call('POST', '/api/devices', { brand_id: b.id, name: `FP5 ${tag}` })).body;
  const r = (await admin.call('POST', '/api/repair-types', { name: `Back cover ${tag}` })).body;
  await admin.call('POST', '/api/offers', { device_id: d.id, repair_type_id: r.id, price_type: 'quote', turnaround: '2 days' });
  const page = (await admin.call('GET', '/api/pages?type=repair')).body.find((p) => p.device_id === d.id);

  assert.equal((await client(srv.base).call('GET', `/api/pages/${page.id}/preview`)).status, 401);
  const res = await admin.call('GET', `/api/pages/${page.id}/preview`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  assert.equal(res.headers.get('x-theme'), 'default');
  assert.match(res.body, /<meta name="robots" content="noindex">/);
  assert.ok(res.body.includes(`<h1>FP5 ${tag} back cover ${tag}</h1>`) || res.body.includes(`FP5 ${tag} back cover ${tag} in `));
  assert.ok(res.body.includes('Ask for a quote'));
  assert.equal(res.body.match(/parts4cells\.com/g).length, 1);
  assert.ok(!/<script(?! type="application\/ld\+json")/i.test(res.body), 'no script except structured data');
  assert.equal((await admin.call('GET', '/api/pages/999999/preview')).status, 404);
  // Still a draft, so the public path is not served.
  assert.equal((await fetch(srv.base + page.path)).status, 404);
});

test('publishing over HTTP: a blocked page needs noindex, and every page reports its quality check', async () => {
  const anon = client(srv.base);
  assert.equal((await anon.call('POST', '/api/pages/check', {})).status, 401);
  assert.equal((await anon.call('POST', '/api/pages/publish-ready', {})).status, 401);
  const b = (await admin.call('POST', '/api/brands', { name: `Sony ${tag}` })).body;
  const d = (await admin.call('POST', '/api/devices', { brand_id: b.id, name: `Xperia ${tag}` })).body;
  const r = (await admin.call('POST', '/api/repair-types', { name: `Camera glass ${tag}` })).body;
  await admin.call('POST', '/api/offers', { device_id: d.id, repair_type_id: r.id, price_type: 'quote' });
  const page = (await admin.call('GET', '/api/pages?type=repair')).body.find((p) => p.device_id === d.id);
  assert.equal(page.check.level, 'block');
  assert.ok(page.check.items.every((i) => i.message && i.level && i.rule));

  const refused = await admin.call('POST', `/api/pages/${page.id}/publish`, {});
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /turnaround/);
  const ok = await admin.call('POST', `/api/pages/${page.id}/publish`, { noindex: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.status, 'published');
  const live = await fetch(srv.base + page.path);
  assert.equal(live.status, 200);
  assert.match(await live.text(), /<meta name="robots" content="noindex">/);
  assert.equal((await admin.call('POST', `/api/pages/${page.id}/unpublish`, {})).body.status, 'unpublished');
  assert.equal((await fetch(srv.base + page.path)).status, 404);
  assert.equal((await admin.call('POST', '/api/pages/999999/publish', { noindex: true })).status, 404);

  const all = await admin.call('POST', '/api/pages/check', {});
  assert.equal(all.status, 200);
  assert.ok(all.body.checked >= 1);
  const s = (await admin.call('GET', '/api/pages/summary')).body;
  assert.ok(s.by_check.block >= 1);
  const pr = await admin.call('POST', '/api/pages/publish-ready', {});
  assert.equal(pr.status, 200);
  assert.ok(Array.isArray(pr.body.paths));
});
