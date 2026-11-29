// Shop data services on an in-memory SQLite database: validation, slugs, references, prices.
const test = require('node:test');
const assert = require('node:assert');
const db = require('../src/db');
const { nodeDriver } = require('../src/drivers/node');

db.setDriver(nodeDriver(':memory:'));
db.migrate();
const C = require('../src/catalog');
const settings = require('../src/settings');

const brand = () => C.save('brands', { name: 'Apple' });
let apple; let ip15; let screen; let downtown;
test.before(() => {
  apple = brand();
  ip15 = C.save('devices', { brand_id: apple.id, name: 'iPhone 15', family: 'iPhone' });
  screen = C.save('repair_types', { name: 'Screen repair', description: 'We replace the glass and display.' });
  downtown = C.save('locations', { name: 'Downtown store', country: 'us', hours: [{ day: 'tue', opens: '09:00', closes: '18:00' }, { day: 'mon', opens: '09:00', closes: '18:00' }] });
});

test('slugs are made from the name, kept unique and checked', () => {
  assert.equal(ip15.slug, 'iphone-15');
  assert.equal(C.slugify('Café & Phones  Ü'), 'cafe-and-phones-u');
  assert.throws(() => C.save('brands', { name: 'apple' }), /already uses the slug "apple"/);
  assert.throws(() => C.save('brands', { name: 'X', slug: 'Bad Slug' }), /Slug may only use/);
  assert.throws(() => C.save('brands', { name: '!!!' }), /Could not make a slug/);
  const s = C.save('brands', { name: 'Samsung', slug: 'samsung-galaxy' });
  assert.equal(s.slug, 'samsung-galaxy');
  // Updating with the same slug is not a clash with itself.
  assert.equal(C.save('brands', { name: 'Samsung' }, s.id).slug, 'samsung-galaxy');
});

test('fields are validated and unknown fields are refused', () => {
  assert.throws(() => C.save('brands', {}), /Enter the name/);
  assert.throws(() => C.save('brands', { name: 'A', supplier: 'Other' }), /Unknown field: supplier/);
  assert.throws(() => C.save('devices', { name: 'Pixel 9' }), /Enter the brand id/);
  assert.throws(() => C.save('devices', { name: 'Pixel 9', brand_id: 999 }), /no brand with id 999/);
  assert.throws(() => C.save('locations', { name: 'L2', country: 'USA' }), /two letter country code/);
  assert.throws(() => C.save('locations', { name: 'L2', latitude: 91 }), /latitude must be a number from -90 to 90/);
  assert.throws(() => C.save('locations', { name: 'L2', hours: [{ day: 'mon', opens: '18:00', closes: '09:00' }] }), /opens before closes/);
  assert.throws(() => C.save('areas', { name: 'Midtown' }), /Enter the service modes/);
  assert.throws(() => C.save('areas', { name: 'Midtown', service_modes: ['teleport'] }), /can only include/);
  assert.throws(() => C.save('brands', { name: 'x'.repeat(61) }), /too long/);
});

test('locations store country codes in upper case and hours in day order', () => {
  assert.equal(downtown.country, 'US');
  assert.deepEqual(downtown.hours.map((h) => h.day), ['mon', 'tue']);
});

test('areas keep their service modes as a list', () => {
  const a = C.save('areas', { name: 'Midtown', kind: 'suburb', location_id: downtown.id, service_modes: 'walk_in, mail_in, walk_in', local_text: 'Ten minutes on the 4 bus.' });
  assert.deepEqual(a.service_modes, ['walk_in', 'mail_in']);
  assert.equal(C.read('areas', a.id).local_text, 'Ten minutes on the 4 bus.');
  assert.equal(C.list('areas', { location_id: String(downtown.id) }).length, 1);
});

test('offers: a price is only what the shop typed, never guessed', () => {
  assert.throws(() => C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, price_type: 'fixed' }), /Enter the price/);
  assert.throws(() => C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, price_type: 'quote', price: 50 }), /has no price/);
  assert.throws(() => C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, price_type: 'fixed', price: '$89' }), /amount like 89/);
  // No currency on the offer and none set for the shop: refused rather than assumed.
  assert.throws(() => C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, price_type: 'fixed', price: 89.99 }), /Enter the currency/);
  settings.updateSettings({ currency: 'usd' });
  const o = C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, price_type: 'fixed', price: '89.99', turnaround: 'Same day' });
  assert.equal(o.price, 89.99);
  assert.equal(o.currency, 'USD');
  assert.equal(o.in_stock, true);
  assert.equal(o.source, 'manual');
  assert.match(o.confirmed_on, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(db.get('SELECT price_cents FROM offers WHERE id = ?', o.id).price_cents, 8999);
  const q = C.save('offers', { price_type: 'quote', price: null }, o.id);
  assert.equal(q.price, null);
  assert.equal(q.turnaround, 'Same day', 'fields not sent are kept');
  // The database refuses a quote with a price even if the service check is bypassed.
  assert.throws(() => db.run('UPDATE offers SET price_cents = 100 WHERE id = ?', o.id), /CHECK constraint/);
});

test('offers: one per device, repair and location', () => {
  const pixel = C.save('devices', { brand_id: apple.id, name: 'iPhone 14' });
  const a = C.save('offers', { device_id: pixel.id, repair_type_id: screen.id, price_type: 'from', price: 79, currency: 'USD' });
  assert.throws(() => C.save('offers', { device_id: pixel.id, repair_type_id: screen.id, price_type: 'fixed', price: 99 }), new RegExp(`offer ${a.id}`));
  const b = C.save('offers', { device_id: pixel.id, repair_type_id: screen.id, location_id: downtown.id, price_type: 'fixed', price: 99 });
  assert.equal(b.location_id, downtown.id);
  assert.equal(C.list('offers', { device_id: pixel.id }).length, 2);
  assert.equal(C.list('offers', { device_id: pixel.id, location_id: 'null' }).length, 1);
});

test('FAQs must point at a real record of their scope', () => {
  assert.throws(() => C.save('faqs', { scope: 'device', question: 'Q?', answer: 'A.' }), /Choose which device/);
  assert.throws(() => C.save('faqs', { scope: 'device', scope_id: 999, question: 'Q?', answer: 'A.' }), /no device with id 999/);
  const f = C.save('faqs', { scope: 'device', scope_id: ip15.id, question: 'Do you keep Face ID working?', answer: 'Yes, the sensor stays in place.' });
  assert.equal(f.scope_id, ip15.id);
  const g = C.save('faqs', { scope: 'shop', scope_id: 5, question: 'Do I need an appointment?', answer: 'No, walk in.' });
  assert.equal(g.scope_id, null);
});

test('deleting is refused while other records still use the record', () => {
  assert.throws(() => C.remove('brands', apple.id), /still used by 2 devices/);
  assert.throws(() => C.remove('devices', ip15.id), /1 offer and 1 FAQ/);
  const tmp = C.save('repair_types', { name: 'Back glass' });
  assert.deepEqual(C.remove('repair_types', tmp.id), { ok: true });
  assert.throws(() => C.read('repair_types', tmp.id), /No repair type with id/);
  assert.throws(() => C.read('repair_types', 'abc'), /No repair type/);
});

test('the shop record: one row, edited in place', () => {
  assert.equal(C.getShop().name, null);
  const s = C.updateShop({ name: 'Corner Phone Fix', year_opened: 2014, email: 'hi@example.com' }, 'test');
  assert.equal(s.name, 'Corner Phone Fix');
  assert.equal(C.updateShop({ phone: '+1 (555) 010-0000' }).year_opened, 2014);
  assert.throws(() => C.updateShop({ email: 'nope' }), /email address/);
  assert.throws(() => C.updateShop({ year_opened: 1800 }), /from 1900/);
  assert.throws(() => C.updateShop({ parts_supplier: 'Other' }), /Unknown field/);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM shop').n, 1);
  assert.throws(() => db.run('INSERT INTO shop (id) VALUES (2)'), /CHECK constraint/);
});

test('changes are written to the audit log', () => {
  const n = db.get("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'offers.%' OR action LIKE 'brands.%'").n;
  assert.ok(n >= 4);
});

test('no shop data field can name, link or switch a parts supplier', () => {
  const names = [...Object.keys(C.SHOP_FIELDS), ...Object.values(C.ENTITIES).flatMap((e) => Object.keys(e.fields))];
  for (const k of names) assert.doesNotMatch(k, /supplier|parts4|p4c|vendor|partner|wholesale/i, k);
  assert.doesNotMatch(Object.keys(C.ENTITIES).join(','), /supplier|vendor/i);
});
