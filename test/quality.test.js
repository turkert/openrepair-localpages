// Quality check on an in-memory database: block rules, near-duplicate text, warnings, publishing rules
// and noindex for a live page that stops passing.
const test = require('node:test');
const assert = require('node:assert');
const db = require('../src/db');
const { nodeDriver } = require('../src/drivers/node');

db.setDriver(nodeDriver(':memory:'));
db.migrate();
const C = require('../src/catalog');
const S = require('../src/settings');
const R = require('../src/render');
const Q = require('../src/quality');
const { verifyPage } = require('../src/verify-page');

const ORIGIN = 'https://fix.example';
const NOW = Date.parse('2026-12-02T12:00:00Z');
const pageAt = (path) => db.get('SELECT * FROM pages WHERE path = ?', path);
const check = (path) => { Q.checkAll({ now: NOW }); return JSON.parse(pageAt(path).check_json); };
const rules = (path, level) => check(path).items.filter((i) => !level || i.level === level).map((i) => i.rule);

S.updateSettings({ currency: 'GBP' });
require('../src/planner').syncPages();
let apple; let samsung; let ip15; let ip14; let screen; let battery; let area;

test('a shop without name, phone or address blocks every page', () => {
  Q.checkAll({ now: NOW });
  const home = JSON.parse(pageAt('/').check_json);
  assert.equal(home.level, 'block');
  assert.equal(home.items.filter((i) => i.rule === 'shop_details').length, 3);
  assert.equal(pageAt('/').status, 'blocked');
  C.updateShop({ name: 'Fix It Fast', phone: '0113 496 0000' });
  C.save('locations', { name: 'Main', street: '1 High St', locality: 'Leeds', postal_code: 'LS1 1AA' });
  assert.ok(!rules('/').includes('shop_details'));
});

test('a service area shop passes the address rule without a street', () => {
  C.updateShop({ service_area_only: true });
  db.run("UPDATE locations SET street = NULL");
  db.clearRenderCache();
  assert.ok(!rules('/contact/').includes('shop_details'), 'town plus service area only is enough');
  C.updateShop({ service_area_only: false });
  assert.ok(rules('/contact/').includes('shop_details'), 'no street and not service area only');
  db.run("UPDATE locations SET street = '1 High St'");
  db.clearRenderCache();
});

test('a repair page needs a turnaround and 4 real facts', () => {
  apple = C.save('brands', { name: 'Apple' });
  ip15 = C.save('devices', { brand_id: apple.id, name: 'iPhone 15' });
  battery = C.save('repair_types', { name: 'Battery replacement' });
  const o = C.save('offers', { device_id: ip15.id, repair_type_id: battery.id, price_type: 'quote' });
  const path = '/apple/iphone-15/battery-replacement/';
  const c = check(path);
  assert.deepEqual(c.items.filter((i) => i.level === 'block').map((i) => i.rule).sort(), ['repair_facts', 'turnaround']);
  assert.match(c.items.find((i) => i.rule === 'repair_facts').message, /0 of the 4 details/);
  assert.equal(pageAt(path).status, 'blocked');

  C.save('offers', { turnaround: '1 hour', warranty: '6 months', part_grade: 'Original pull' }, o.id);
  assert.match(check(path).items.find((i) => i.rule === 'repair_facts').message, /3 of the 4 details/, 'a quote is not a price, and in stock is not counted');
  C.save('repair_types', { symptoms: 'The phone dies before the end of the day.' }, battery.id);
  assert.ok(!rules(path, 'block').includes('repair_facts'));
  assert.ok(!rules(path, 'block').includes('turnaround'));
});

test('pages that differ only by model name and price are blocked as near duplicates', () => {
  ip14 = C.save('devices', { brand_id: apple.id, name: 'iPhone 14' });
  screen = C.save('repair_types', { name: 'Screen repair', description: 'We fit a new display while you wait.' });
  const a = C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, price_type: 'fixed', price: 199, turnaround: 'Same day', warranty: '90 days', confirmed_on: '2026-11-30' });
  C.save('offers', { device_id: ip14.id, repair_type_id: screen.id, price_type: 'fixed', price: 149, turnaround: 'Same day', warranty: '90 days', confirmed_on: '2026-11-30' });
  const p15 = '/apple/iphone-15/screen-repair/'; const p14 = '/apple/iphone-14/screen-repair/';
  const c = check(p15);
  const dup = c.items.find((i) => i.rule === 'duplicate');
  assert.ok(dup, JSON.stringify(c.items));
  assert.ok(dup.message.includes(p14));
  assert.equal(pageAt(p14).check_level, 'block');

  // Something written for one repair only makes the pair different enough.
  C.save('faqs', { scope: 'offer', scope_id: a.id, question: 'Do you keep Face ID working on the iPhone 15?',
    answer: 'Yes. We move the original sensor flex across by hand under the microscope, test True Tone and the proximity sensor, and you can check everything at the counter before you pay for the screen.' });
  C.save('faqs', { scope: 'device', scope_id: ip14.id, question: 'Is the iPhone 14 screen glued in?',
    answer: 'It is sealed with an adhesive gasket that we replace with a fresh one, so splash resistance comes back close to how it left the factory, and we let it cure for half an hour.' });
  assert.ok(!rules(p15).includes('duplicate'), JSON.stringify(check(p15).items));
  assert.ok(!rules(p14).includes('duplicate'));
});

test('two pages with the same title are blocked', () => {
  samsung = C.save('brands', { name: 'Samsung' });
  const dupName = C.save('devices', { brand_id: samsung.id, name: 'iPhone 15', slug: 'iphone-15-samsung' });
  C.save('offers', { device_id: dupName.id, repair_type_id: battery.id, price_type: 'quote', turnaround: '1 day' });
  assert.ok(rules('/samsung/iphone-15-samsung/', 'block').includes('unique_title'));
  C.remove('offers', db.get('SELECT id FROM offers WHERE device_id = ?', dupName.id).id);
  C.remove('devices', dupName.id);
  assert.ok(!rules('/apple/iphone-15/', 'block').includes('unique_title'));
});

test('an area page needs local detail and the shop\'s own words', () => {
  area = C.save('areas', { name: 'Headingley', service_modes: 'walk_in' });
  const path = '/areas/headingley/';
  assert.deepEqual(rules(path, 'block').filter((r) => r.startsWith('area')).sort(), ['area_detail', 'area_text']);
  C.save('areas', { days_served: 'Every weekday', local_text: 'Short text.' }, area.id);
  assert.deepEqual(rules(path, 'block').filter((r) => r.startsWith('area')), ['area_text']);
  C.save('areas', { local_text: 'Most of our Headingley customers are students from the campus up the road, so we keep common batteries and screens for the models we see most and can usually fix a phone between lectures. If you cannot get to us, we collect from the cricket ground car park on weekday afternoons.' }, area.id);
  assert.ok(!rules(path, 'block').some((r) => r.startsWith('area')));
});

test('warnings: old prices, missing FAQs, few links in; they do not block', () => {
  const o = db.get('SELECT id FROM offers WHERE device_id = ? AND repair_type_id = ?', ip15.id, screen.id);
  db.run("UPDATE offers SET confirmed_on = '2026-04-01' WHERE id = ?", o.id);
  db.clearRenderCache();
  const c = check('/apple/iphone-15/screen-repair/');
  const age = c.items.find((i) => i.rule === 'price_age');
  assert.equal(age.level, 'warn');
  assert.match(age.message, /245 days ago/);
  assert.ok(rules('/repairs/battery-replacement/', 'warn').includes('faq'));
  assert.ok(!rules('/contact/').includes('faq'), 'no FAQ advice where FAQs cannot be shown');
  assert.ok(!rules('/').includes('inbound_links'), 'the home page needs no links in');
});

test('checks go stale after any data change and run again when needed', () => {
  Q.checkAll({ now: NOW });
  assert.equal(Q.isStale(), false);
  C.updateShop({ about: 'Family run since 2009.' });
  assert.equal(Q.isStale(), true, 'shop data change');
  Q.ensureChecks();
  assert.equal(Q.isStale(), false);
  S.updateSettings({ site_name: 'Fix It Fast' });
  assert.equal(Q.isStale(), true, 'settings change');
});

test('a blocked page can only be published as noindex', () => {
  const area2 = C.save('areas', { name: 'Kirkstall', service_modes: 'pickup_dropoff' });
  const page = pageAt('/areas/kirkstall/');
  Q.ensureChecks();
  assert.equal(pageAt('/areas/kirkstall/').status, 'blocked');
  assert.throws(() => Q.publishPage(page.id, {}, 'test'), (e) => e.status === 409 && /Write at least 40 words/.test(e.message));
  const r = Q.publishPage(page.id, { noindex: true }, 'test');
  assert.equal(r.status, 'published');
  assert.equal(r.noindex, 1);
  const out = R.renderPublished('/areas/kirkstall/', ORIGIN);
  assert.match(out.html, /<meta name="robots" content="noindex">/);
  assert.ok(verifyPage(out.html).ok, 'the parts mention is on noindex pages too');
  Q.unpublishPage(page.id, 'test');
  assert.equal(R.renderPublished('/areas/kirkstall/', ORIGIN), null);
  C.remove('areas', area2.id);
});

test('publish ready publishes passing pages only; a live page that starts failing turns noindex', () => {
  C.save('areas', { name: 'Burley', service_modes: 'walk_in' });
  const res = Q.publishReady('test');
  assert.ok(res.published > 0);
  assert.ok(res.paths.includes('/apple/iphone-15/screen-repair/'));
  for (const p of db.all("SELECT * FROM pages WHERE status = 'published'")) assert.notEqual(p.check_level, 'block', p.path);
  assert.equal(pageAt('/areas/burley/').status, 'blocked', 'blocked pages stay unpublished');
  assert.ok(db.all('SELECT action FROM audit_log').some((a) => a.action === 'page.publish_ready'));

  const path = '/apple/iphone-15/screen-repair/';
  assert.ok(!R.renderPublished(path, ORIGIN).html.includes('noindex'));
  // The shop clears the turnaround: the page stays live but leaves search results until it is fixed.
  const o = db.get('SELECT id FROM offers WHERE device_id = ? AND repair_type_id = ?', ip15.id, screen.id);
  C.save('offers', { turnaround: '' }, o.id);
  const live = R.renderPublished(path, ORIGIN);
  assert.match(live.html, /<meta name="robots" content="noindex">/);
  assert.equal(pageAt(path).status, 'published');
  C.save('offers', { turnaround: 'Same day' }, o.id);
  assert.ok(!R.renderPublished(path, ORIGIN).html.includes('noindex'));
});

test('masking and similarity helpers', () => {
  const site = R.loadSite();
  const mask = Q.nameMasker(site);
  assert.deepEqual(mask('iPhone 15 screen repair in Leeds: £199!'), ['xname', 'xname', 'in', 'xname', 'xnum']);
  assert.deepEqual(mask('iPhone 14 battery'), ['xname', 'battery'], 'longest names first, whole words only');
  assert.equal(Q.shingles(['a', 'b']).size, 1);
  assert.equal(Q.shingles('a b c d e f'.split(' ')).size, 2);
  const s = [new Set(['x', 'y']), new Set(['x', 'y']), new Set(['z'])];
  const best = Q.mostSimilar(s);
  assert.deepEqual(best.map((b) => b.index), [1, 0, -1]);
  assert.equal(best[0].score, 1);
});

test('the quality check never touches the parts supplier', () => {
  const src = require('node:fs').readFileSync(require.resolve('../src/quality.js'), 'utf8');
  assert.ok(!/parts4cells|parts-supplier|supplier/i.test(src), 'the check has no say over the parts mention');
});
