// Shop data REST routes over HTTP: npm test, or TEST_URL=http://localhost:8787 npm test (wrangler dev).
const test = require('node:test');
const assert = require('node:assert');
const { startServer, adminClient, client } = require('./helpers');

let srv; let admin;
test.before(async () => { srv = await startServer(); admin = await adminClient(srv.base); });
test.after(() => srv.close());

// Test files may run against one shared wrangler dev database, so names carry a unique tag.
const tag = Date.now().toString(36);

test('shop data routes need sign-in', async () => {
  const anon = client(srv.base);
  for (const p of ['/api/shop', '/api/offers', '/api/devices', '/api/areas']) assert.equal((await anon.call('GET', p)).status, 401, p);
});

test('a shop can enter its devices, repairs and prices through the API', async () => {
  const shop = await admin.call('PUT', '/api/shop', { name: 'Corner Phone Fix', languages: 'English, Spanish' });
  assert.equal(shop.status, 200, JSON.stringify(shop.body));
  assert.equal((await admin.call('GET', '/api/shop')).body.languages, 'English, Spanish');

  const b = await admin.call('POST', '/api/brands', { name: `Google ${tag}` });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  const d = (await admin.call('POST', '/api/devices', { brand_id: b.body.id, name: `Pixel 9 ${tag}` })).body;
  assert.equal(d.slug, `pixel-9-${tag}`);
  const r = (await admin.call('POST', '/api/repair-types', { name: `Battery ${tag}` })).body;
  const o = await admin.call('POST', '/api/offers', { device_id: d.id, repair_type_id: r.id, price_type: 'fixed', price: 69, currency: 'EUR' });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  assert.equal(o.body.price, 69);

  const listed = (await admin.call('GET', `/api/offers?device_id=${d.id}`)).body;
  assert.equal(listed.length, 1);
  const upd = await admin.call('PUT', `/api/offers/${o.body.id}`, { price: '64.50' });
  assert.equal(upd.body.price, 64.5);
  assert.equal(upd.body.currency, 'EUR');

  const bad = await admin.call('POST', '/api/offers', { device_id: d.id, repair_type_id: r.id, price_type: 'quote', price: 10 });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /no price/);

  const inUse = await admin.call('DELETE', `/api/devices/${d.id}`);
  assert.equal(inUse.status, 409);
  assert.match(inUse.body.error, /still used by 1 offer/);
  assert.equal((await admin.call('DELETE', `/api/offers/${o.body.id}`)).status, 200);
  assert.equal((await admin.call('GET', `/api/offers/${o.body.id}`)).status, 404);
  assert.equal((await admin.call('DELETE', `/api/devices/${d.id}`)).status, 200);
});

test('editors can enter shop data but only managers can delete it', async () => {
  const email = `editor-${tag}@example.com`;
  const u = await admin.call('POST', '/api/users', { name: 'Ed', email, password: 'editor password 1', role: 'editor' });
  assert.equal(u.status, 200, JSON.stringify(u.body));
  const ed = client(srv.base);
  assert.equal((await ed.call('POST', '/api/login', { email, password: 'editor password 1' })).status, 200);
  const a = await ed.call('POST', '/api/areas', { name: `Riverside ${tag}`, service_modes: ['pickup_dropoff'], local_text: 'Free pickup on Saturdays.' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual(a.body.service_modes, ['pickup_dropoff']);
  assert.equal((await ed.call('DELETE', `/api/areas/${a.body.id}`)).status, 403);
  assert.equal((await admin.call('DELETE', `/api/areas/${a.body.id}`)).status, 200);
});

test('cross-site writes to shop data are blocked', async () => {
  const r = await admin.call('POST', '/api/brands', { name: `Evil ${tag}` }, { Origin: 'https://evil.example' });
  assert.equal(r.status, 403);
});
