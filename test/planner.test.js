// Page planner on an in-memory SQLite database: which pages exist, their paths, redirects on slug change.
const test = require('node:test');
const assert = require('node:assert');
const db = require('../src/db');
const { nodeDriver } = require('../src/drivers/node');

db.setDriver(nodeDriver(':memory:'));
db.migrate();
const C = require('../src/catalog');
const P = require('../src/planner');
require('../src/settings').updateSettings({ currency: 'USD' });

const paths = () => P.listPages().map((p) => p.path).sort();
const page = (key) => db.get('SELECT * FROM pages WHERE key = ?', key);

let apple; let ip15; let screen; let battery;
test.before(() => {
  apple = C.save('brands', { name: 'Apple' });
  ip15 = C.save('devices', { brand_id: apple.id, name: 'iPhone 15' });
  screen = C.save('repair_types', { name: 'Screen repair' });
  battery = C.save('repair_types', { name: 'Battery replacement' });
});

test('an empty shop has only a home and a contact page', () => {
  assert.deepEqual(paths(), ['/', '/contact/']);
});

test('brands, devices and repair types get pages only once the shop offers a repair for them', () => {
  C.save('devices', { brand_id: apple.id, name: 'iPhone 13' }); // no offer: no page
  C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, price_type: 'fixed', price: 199, turnaround: 'Same day' });
  assert.deepEqual(paths(), ['/', '/apple/', '/apple/iphone-15/', '/apple/iphone-15/screen-repair/', '/contact/', '/prices/', '/repairs/screen-repair/']);
  C.save('offers', { device_id: ip15.id, repair_type_id: battery.id, price_type: 'quote' });
  assert.ok(paths().includes('/apple/iphone-15/battery-replacement/'));
  assert.ok(paths().includes('/repairs/battery-replacement/'));
  assert.ok(!paths().some((p) => p.includes('iphone-13')));
});

test('one page per offer, never one per keyword or town', () => {
  for (const n of ['Riverside', 'Hillview', 'Old Town']) C.save('areas', { name: n, service_modes: ['walk_in'] });
  const repairs = P.listPages({ type: 'repair' });
  assert.equal(repairs.length, db.get('SELECT COUNT(*) AS n FROM offers').n);
  assert.equal(P.listPages({ type: 'area' }).length, 3);
  // No page mixes a repair with an area: repair by area pages are not planned.
  assert.ok(!paths().some((p) => p.startsWith('/areas/') && p.split('/').length > 4));
});

test('about and warranty pages follow the shop text', () => {
  C.updateShop({ about: 'Family run since 2014.' });
  assert.ok(paths().includes('/about/'));
  assert.ok(!paths().includes('/warranty/'));
  C.updateShop({ about: '' });
  assert.ok(!paths().includes('/about/'));
});

test('a slug change moves the page, keeps its status and leaves a 301 redirect', () => {
  const key = `repair:${ip15.id}:${screen.id}:0`;
  db.run("UPDATE pages SET status = 'published' WHERE key = ? OR key = ?", key, `device:${ip15.id}`);
  const before = page(key);
  C.save('devices', { slug: 'iphone-15-pro' }, ip15.id);
  const after = page(key);
  assert.equal(after.id, before.id);
  assert.equal(after.status, 'published');
  assert.equal(after.path, '/apple/iphone-15-pro/screen-repair/');
  const r = Object.fromEntries(P.listRedirects().map((x) => [x.from_path, x.to_path]));
  assert.equal(r['/apple/iphone-15/screen-repair/'], '/apple/iphone-15-pro/screen-repair/');
  assert.equal(r['/apple/iphone-15/'], '/apple/iphone-15-pro/');
  assert.deepEqual(P.resolvePath('/apple/iphone-15/screen-repair/'), { redirect: '/apple/iphone-15-pro/screen-repair/' });
  // The battery page is still a draft, so its old path is not redirected to it yet.
  assert.equal(P.resolvePath('/apple/iphone-15/battery-replacement/'), null);
});

test('redirects never chain and never point at themselves', () => {
  C.save('devices', { slug: 'iphone-15-pro-max' }, ip15.id);
  const r = Object.fromEntries(P.listRedirects().map((x) => [x.from_path, x.to_path]));
  assert.equal(r['/apple/iphone-15/screen-repair/'], '/apple/iphone-15-pro-max/screen-repair/');
  assert.equal(r['/apple/iphone-15-pro/screen-repair/'], '/apple/iphone-15-pro-max/screen-repair/');
  // Back to the first slug: that path is a live page again, so it is no longer redirected.
  C.save('devices', { slug: 'iphone-15' }, ip15.id);
  const back = Object.fromEntries(P.listRedirects().map((x) => [x.from_path, x.to_path]));
  assert.equal(back['/apple/iphone-15/screen-repair/'], undefined);
  assert.equal(back['/apple/iphone-15-pro-max/screen-repair/'], '/apple/iphone-15/screen-repair/');
  for (const [from, to] of Object.entries(back)) {
    assert.notEqual(from, to);
    assert.equal(back[to], undefined, `${from} chains through ${to}`);
  }
});

test('two devices can swap slugs', () => {
  const s24 = C.save('devices', { brand_id: apple.id, name: 'Galaxy A' });
  const s25 = C.save('devices', { brand_id: apple.id, name: 'Galaxy B' });
  C.save('offers', { device_id: s24.id, repair_type_id: screen.id, price_type: 'quote' });
  C.save('offers', { device_id: s25.id, repair_type_id: screen.id, price_type: 'quote' });
  C.save('devices', { slug: 'swap-tmp' }, s24.id);
  C.save('devices', { slug: 'galaxy-a' }, s25.id);
  C.save('devices', { slug: 'galaxy-b' }, s24.id);
  assert.equal(page(`device:${s24.id}`).path, '/apple/galaxy-b/');
  assert.equal(page(`device:${s25.id}`).path, '/apple/galaxy-a/');
  const r = P.listRedirects().map((x) => x.from_path);
  assert.ok(!r.includes('/apple/galaxy-a/') && !r.includes('/apple/galaxy-b/'), 'live paths are never redirected');
});

test('removing an offer removes its page and any redirect to it', () => {
  const o = db.get('SELECT id FROM offers WHERE device_id = ? AND repair_type_id = ?', ip15.id, screen.id);
  C.remove('offers', o.id);
  assert.ok(!paths().includes('/apple/iphone-15/screen-repair/'));
  assert.ok(!P.listRedirects().some((x) => x.to_path === '/apple/iphone-15/screen-repair/'));
  C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, price_type: 'fixed', price: 199 });
  assert.ok(paths().includes('/apple/iphone-15/screen-repair/'));
});

test('store pages appear only for shops with several stores', () => {
  const north = C.save('locations', { name: 'North store' });
  assert.equal(P.listPages({ type: 'location' }).length, 0);
  // One store: its own offer for a repair the shop already lists is a clash, reported, not guessed.
  C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, location_id: north.id, price_type: 'fixed', price: 189 });
  const s = P.summary();
  assert.equal(s.conflicts.length, 1);
  assert.match(s.conflicts[0].problem, /Two pages would use \/apple\/iphone-15\/screen-repair\//);
  // A second store: store offers move under /locations/ and each store gets its page.
  C.save('locations', { name: 'South store' });
  assert.ok(paths().includes('/locations/north-store/apple/iphone-15/screen-repair/'));
  assert.ok(paths().includes('/locations/north-store/'));
  assert.ok(paths().includes('/locations/south-store/'));
  assert.equal(P.summary().conflicts.length, 0);
  const label = P.listPages({ type: 'repair' }).find((p) => p.location_id === north.id).label;
  assert.equal(label, 'iPhone 15 screen repair (North store)');
});

test('a brand cannot take a path the site itself uses', () => {
  for (const slug of ['admin', 'repairs', 'areas', 'prices']) {
    assert.throws(() => C.save('brands', { name: 'X', slug }), /used by the site itself/);
  }
  // Data from before this rule is reported and its pages are left out, instead of hiding /repairs/.
  db.run("INSERT INTO brands (name, slug) VALUES ('Repairs Co', 'repairs')");
  const b = db.get("SELECT id FROM brands WHERE slug = 'repairs'");
  db.run("INSERT INTO devices (brand_id, name, slug) VALUES (?, 'Old phone', 'old-phone')", b.id);
  const d = db.get("SELECT id FROM devices WHERE slug = 'old-phone'");
  db.run("INSERT INTO offers (device_id, repair_type_id, price_type) VALUES (?, ?, 'quote')", d.id, screen.id);
  const r = P.syncPages();
  assert.ok(r.conflicts.some((c) => /brand slug "repairs"/.test(c.problem)));
  assert.ok(!paths().some((p) => p.startsWith('/repairs/old-phone')));
  assert.equal(db.get("SELECT COUNT(*) AS n FROM pages WHERE path = '/repairs/'").n, 0);
});

test('every planned path is lower case, starts and ends with a slash and is unique', () => {
  const all = P.listPages().map((p) => p.path);
  assert.equal(new Set(all).size, all.length);
  for (const p of all) assert.match(p, /^\/([a-z0-9-]+\/)*$/, p);
  for (const p of P.listPages()) assert.ok(P.TYPES.includes(p.type), p.type);
});

test('sync is idempotent', () => {
  const r = P.syncPages();
  assert.deepEqual([r.added, r.moved, r.removed], [0, 0, 0]);
});
