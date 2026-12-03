// Structured data, sitemap.xml and robots.txt on an in-memory database: markup only from what the page
// shows, no review or supplier markup, prices only as typed, and a sitemap of live indexable pages only.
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
const SC = require('../src/schema');
const { verifyPage } = require('../src/verify-page');
const { handle } = require('../src/app');

const ORIGIN = 'https://fix.example';
const pageAt = (path) => db.get('SELECT * FROM pages WHERE path = ?', path);
const html = (path) => R.renderRow(pageAt(path), { origin: ORIGIN }).html;
const get = (path) => handle(new Request(ORIGIN + path), async () => new Response('x'));
function ld(h) {
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(h);
  return m ? JSON.parse(m[1]) : null;
}
const node = (g, type) => g['@graph'].find((n) => n['@type'] === type);

let ip15; let screen; let battery; let main;
test.before(() => {
  S.updateSettings({ currency: 'GBP', site_name: 'Fix It Fast' });
  C.updateShop({ name: 'Fix It Fast', phone: '0113 496 0000' });
  main = C.save('locations', { name: 'Main', street: '1 High St', locality: 'Leeds', region: 'West Yorkshire', postal_code: 'LS1 1AA', country: 'GB',
    latitude: 53.8, longitude: -1.55,
    hours: [{ day: 'mon', opens: '09:00', closes: '18:00' }, { day: 'tue', opens: '09:00', closes: '18:00' }, { day: 'sat', opens: '10:00', closes: '16:00' }] });
  const apple = C.save('brands', { name: 'Apple' });
  ip15 = C.save('devices', { brand_id: apple.id, name: 'iPhone 15' });
  const ip14 = C.save('devices', { brand_id: apple.id, name: 'iPhone 14' });
  screen = C.save('repair_types', { name: 'Screen repair', description: 'We fit a new display.' });
  battery = C.save('repair_types', { name: 'Battery replacement' });
  C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, price_type: 'fixed', price: 199, turnaround: 'Same day' });
  C.save('offers', { device_id: ip14.id, repair_type_id: screen.id, price_type: 'from', price: 149.5 });
  C.save('offers', { device_id: ip15.id, repair_type_id: battery.id, price_type: 'quote' });
});

test('the home page marks up the site and the store from the shop data', () => {
  const g = ld(html('/'));
  assert.equal(g['@context'], 'https://schema.org');
  assert.equal(node(g, 'WebSite').name, 'Fix It Fast');
  const b = node(g, 'MobilePhoneStore');
  assert.equal(b['@id'], `${ORIGIN}/#location-main`);
  assert.equal(b.telephone, '0113 496 0000');
  assert.deepEqual(b.address, { '@type': 'PostalAddress', streetAddress: '1 High St', addressLocality: 'Leeds', addressRegion: 'West Yorkshire', postalCode: 'LS1 1AA', addressCountry: 'GB' });
  assert.deepEqual(b.geo, { '@type': 'GeoCoordinates', latitude: 53.8, longitude: -1.55 });
  assert.deepEqual(b.openingHoursSpecification, [
    { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday'], opens: '09:00:00', closes: '18:00:00' },
    { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Saturday'], opens: '10:00:00', closes: '16:00:00' },
  ]);
});

test('a repair page has a Service with the price as typed, pointing at the store, and breadcrumbs', () => {
  db.run("UPDATE pages SET status = 'published' WHERE path = '/'");
  const g = ld(html('/apple/iphone-15/screen-repair/'));
  const s = node(g, 'Service');
  assert.equal(s.name, 'iPhone 15 screen repair');
  assert.equal(s.serviceType, 'Screen repair');
  assert.deepEqual(s.provider, [{ '@id': `${ORIGIN}/#location-main` }]);
  assert.deepEqual(s.offers, { '@type': 'Offer', price: '199.00', priceCurrency: 'GBP' });
  assert.deepEqual(s.areaServed, { '@type': 'City', name: 'Leeds' });
  const crumbs = node(g, 'BreadcrumbList').itemListElement;
  assert.equal(crumbs.length, 2, 'only crumbs to live pages and the current one are shown');
  assert.equal(crumbs.at(-1).name, 'Screen repair');
  assert.equal(crumbs.at(-1).item, undefined, 'the current page has no link');

  const from = node(ld(html('/apple/iphone-14/screen-repair/')), 'Service').offers;
  assert.deepEqual(from, { '@type': 'Offer', priceCurrency: 'GBP', priceSpecification: { '@type': 'PriceSpecification', minPrice: '149.50', priceCurrency: 'GBP' } });
  assert.equal(node(ld(html('/apple/iphone-15/battery-replacement/')), 'Service').offers, undefined, 'a quote on request has no price');
});

test('no page carries review, rating or supplier markup, and every page still verifies', () => {
  for (const p of db.all('SELECT * FROM pages')) {
    const h = html(p.path);
    assert.ok(verifyPage(h).ok, p.path);
    const g = ld(h);
    if (!g) continue;
    assert.deepEqual(SC.forbiddenKeys(g), [], p.path);
    const json = JSON.stringify(g);
    assert.doesNotMatch(json, /parts4cells|aggregateRating|"review"/i, p.path);
  }
});

test('every value in the markup is shown on the page, and the quality check blocks a mismatch', () => {
  const site = R.loadSite();
  for (const p of db.all('SELECT * FROM pages')) {
    const built = R.buildModel(site, p);
    const sc = R.schemaFor(site, p, built, ORIGIN);
    assert.deepEqual(SC.notVisible(sc.visible, built.model), [], p.path);
  }
  Q.checkAll();
  assert.ok(db.all('SELECT check_json FROM pages').every((r) => !r.check_json.includes('"rule":"schema"')));
  // A page model that leaves out the phone number must not have it in the markup.
  const built = R.buildModel(site, pageAt('/contact/'));
  const sc = R.schemaFor(site, pageAt('/contact/'), built, ORIGIN);
  const stripped = JSON.parse(JSON.stringify(built.model).replaceAll('0113 496 0000', ''));
  assert.deepEqual(SC.notVisible(sc.visible, stripped), ['0113 496 0000']);
});

test('a service area shop gets no street address in the markup', () => {
  C.updateShop({ service_area_only: true });
  const b = node(ld(html('/contact/')), 'MobilePhoneStore');
  assert.equal(b.address, undefined);
  assert.equal(b.geo, undefined);
  assert.deepEqual(b.areaServed, { '@type': 'City', name: 'Leeds' });
  assert.ok(!html('/contact/').includes('1 High St'));
  C.updateShop({ service_area_only: false });
});

test('the business type and FAQ markup are shop settings; FAQ markup is off by default', () => {
  C.save('faqs', { scope: 'device', scope_id: ip15.id, question: 'Do you fix Face ID?', answer: 'Yes, in most cases.' });
  assert.equal(S.getSettings().faq_markup, 'off');
  assert.equal(node(ld(html('/apple/iphone-15/')), 'FAQPage'), undefined);
  S.updateSettings({ faq_markup: 'on', business_type: 'ElectronicsStore' });
  const g = ld(html('/apple/iphone-15/'));
  assert.equal(node(g, 'FAQPage').mainEntity[0].name, 'Do you fix Face ID?');
  assert.ok(node(g, 'ElectronicsStore'));
  assert.throws(() => S.updateSettings({ business_type: 'Restaurant' }), /business_type is not valid/);
  assert.throws(() => S.updateSettings({ faq_markup: 'yes' }), /faq_markup is not valid/);
  S.updateSettings({ faq_markup: 'off', business_type: 'MobilePhoneStore' });
});

test('shop text cannot break out of the JSON-LD block', () => {
  C.updateShop({ name: 'Fix </script><script>alert(1)</script> & Co' });
  const h = html('/');
  assert.equal(h.split('</script>').length, 2, 'only the data block closes a script tag');
  assert.equal(node(ld(h), 'WebSite').name, 'Fix </script><script>alert(1)</script> & Co');
  C.updateShop({ name: 'Fix It Fast' });
});

test('sitemap.xml lists live pages that search engines may index, nothing else', async () => {
  db.run("UPDATE pages SET status = 'published', noindex = 0 WHERE path IN ('/', '/apple/iphone-15/screen-repair/', '/contact/')");
  db.run("UPDATE pages SET status = 'published', noindex = 1 WHERE path = '/apple/iphone-15/'");
  db.clearRenderCache();
  const r = await get('/sitemap.xml');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /application\/xml/);
  const xml = await r.text();
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(locs[0], `${ORIGIN}/`, 'home first');
  assert.ok(locs.includes(`${ORIGIN}/contact/`));
  assert.ok(!locs.includes(`${ORIGIN}/apple/iphone-15/`), 'noindex pages are left out');
  assert.ok(!locs.includes(`${ORIGIN}/apple/iphone-15/battery-replacement/`), 'drafts are left out');
  // A live page that the quality check blocks (a quote with no other details) is never listed.
  db.run("UPDATE pages SET status = 'published', noindex = 0 WHERE path = '/apple/iphone-15/battery-replacement/'");
  Q.checkAll();
  assert.equal(pageAt('/apple/iphone-15/battery-replacement/').check_level, 'block');
  assert.ok(!(await (await get('/sitemap.xml')).text()).includes('battery-replacement'));
  assert.doesNotMatch(xml, /parts4cells/i);
});

test('robots.txt keeps the admin and API out and points at the sitemap', async () => {
  const r = await get('/robots.txt');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/plain/);
  const t = await r.text();
  assert.match(t, /^User-agent: \*\nDisallow: \/admin\/\nDisallow: \/api\/\n/);
  assert.ok(t.includes(`Sitemap: ${ORIGIN}/sitemap.xml`));
});
