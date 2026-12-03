// Renderer on an in-memory database: titles with the store's town, prices exactly as typed, nothing
// made up, links only to live pages, the parts mention on every page, the cache and the theme fallback.
const test = require('node:test');
const assert = require('node:assert');
const db = require('../src/db');
const { nodeDriver } = require('../src/drivers/node');

db.setDriver(nodeDriver(':memory:'));
db.migrate();
const C = require('../src/catalog');
const S = require('../src/settings');
const R = require('../src/render');
const supplier = require('../src/parts-supplier');
const { verifyPage } = require('../src/verify-page');
const { BUNDLED } = require('../src/theme');
const { handle } = require('../src/app');

S.updateSettings({ currency: 'GBP', site_name: 'Fix It Fast' });
const ORIGIN = 'https://fix.example';
const pageAt = (path) => db.get('SELECT * FROM pages WHERE path = ?', path);
const html = (path, opts = {}) => R.renderRow(pageAt(path), { origin: ORIGIN, ...opts }).html;
const publish = (...paths) => { for (const p of paths) db.run("UPDATE pages SET status = 'published' WHERE path = ?", p); db.clearRenderCache(); };
const get = (path) => handle(new Request(ORIGIN + path), async () => new Response('x'));
const text = (h) => h.replace(/^[\s\S]*<body>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

let apple; let ip15; let ip14; let screen; let battery; let main;
test.before(() => {
  C.updateShop({ name: 'Fix It Fast', phone: '0113 496 0000' });
  main = C.save('locations', { name: 'Main', street: '1 High St', locality: 'Leeds', postal_code: 'LS1 1AA',
    hours: [{ day: 'mon', opens: '09:00', closes: '18:00' }, { day: 'tue', opens: '09:00', closes: '18:00' }, { day: 'wed', opens: '09:00', closes: '18:00' }, { day: 'sat', opens: '10:00', closes: '16:00' }] });
  apple = C.save('brands', { name: 'Apple' });
  ip15 = C.save('devices', { brand_id: apple.id, name: 'iPhone 15' });
  ip14 = C.save('devices', { brand_id: apple.id, name: 'iPhone 14' });
  screen = C.save('repair_types', { name: 'Screen repair', description: 'We fit a new display.\n\nIt takes about an hour.' });
  battery = C.save('repair_types', { name: 'Battery replacement' });
  C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, price_type: 'fixed', price: 199, turnaround: 'Same day', warranty: '90 days', confirmed_on: '2026-11-30' });
  C.save('offers', { device_id: ip15.id, repair_type_id: battery.id, price_type: 'quote' });
  C.save('offers', { device_id: ip14.id, repair_type_id: screen.id, price_type: 'from', price: 149.5 });
});

test('titles name the repair and the town of the store, from the shop data only', () => {
  const h = html('/apple/iphone-15/screen-repair/');
  assert.match(h, /<title>iPhone 15 screen repair in Leeds \| Fix It Fast<\/title>/);
  assert.match(h, /<h1>iPhone 15 screen repair in Leeds<\/h1>/);
  assert.match(html('/'), /<title>Fix It Fast: phone repair in Leeds<\/title>/);
  assert.match(html('/apple/iphone-15/'), /<h1>iPhone 15 repair in Leeds<\/h1>/);
  assert.match(html('/repairs/screen-repair/'), /<h1>Screen repair in Leeds<\/h1>/);
  assert.match(html('/contact/'), /<title>Contact Fix It Fast<\/title>/);
});

test('every page has a canonical, a description and the parts mention exactly once', () => {
  for (const p of db.all('SELECT * FROM pages')) {
    const r = R.renderRow(p, { origin: ORIGIN });
    assert.equal(r.fallback, false, `${p.path}: ${r.problems.join(' ')}`);
    assert.ok(verifyPage(r.html).ok, p.path);
    assert.equal(r.html.split(supplier.mentionHtml()).length, 2, p.path);
    assert.ok(r.html.includes(`<link rel="canonical" href="${ORIGIN}${p.path}">`), p.path);
    assert.match(r.html, /<meta name="description" content="[^"]{10,}">/, p.path);
    assert.ok(!/[–—]/.test(r.html), `${p.path} has no em or en dash`);
  }
});

test('prices are shown exactly as the shop typed them, and a quote has no number', () => {
  const fixed = html('/apple/iphone-15/screen-repair/');
  assert.ok(fixed.includes('£199'));
  assert.ok(fixed.includes('Price last checked on November 30, 2026.'));
  const quote = text(html('/apple/iphone-15/battery-replacement/'));
  assert.ok(quote.includes('Ask for a quote'));
  assert.ok(!/£|\d+\.\d\d/.test(quote.replace(/0113 496 0000/g, '')), 'no price on a quote page');
  assert.ok(!quote.includes('Price last checked'));
  assert.ok(html('/prices/').includes('From £149.50'));
});

test('fields the shop left empty are left out, not filled in', () => {
  const quote = text(html('/apple/iphone-15/battery-replacement/'));
  assert.ok(!quote.includes('Warranty'), 'no warranty line when the offer has none');
  assert.ok(!quote.includes('Turnaround'));
  assert.ok(!quote.includes('About this battery replacement'), 'no description section when there is no text');
  const withText = text(html('/apple/iphone-15/screen-repair/'));
  assert.ok(withText.includes('Warranty 90 days') && withText.includes('Turnaround Same day'));
  assert.ok(withText.includes('We fit a new display.') && withText.includes('It takes about an hour.'));
});

test('opening hours are grouped by day', () => {
  const t = text(html('/contact/'));
  assert.ok(t.includes('Monday to Wednesday 09:00 to 18:00'), t);
  assert.ok(t.includes('Saturday 10:00 to 16:00'));
  assert.deepEqual(R.hoursRows([{ day: 'mon', opens: '09:00', closes: '17:00' }, { day: 'tue', opens: '09:00', closes: '17:00' }]), [{ days: 'Monday and Tuesday', times: '09:00 to 17:00' }]);
});

test('links point only at published pages; the preview links to drafts too', () => {
  publish('/apple/iphone-15/screen-repair/');
  let h = html('/apple/iphone-15/screen-repair/');
  assert.ok(!h.includes('href="/apple/iphone-14/screen-repair/"'), 'draft page not linked');
  assert.ok(!h.includes('href="/apple/"'), 'draft brand page not linked');
  publish('/apple/iphone-14/screen-repair/', '/apple/');
  h = html('/apple/iphone-15/screen-repair/');
  assert.ok(h.includes('href="/apple/iphone-14/screen-repair/"'));
  assert.ok(h.includes('href="/apple/"'));
  assert.ok(html('/apple/iphone-15/screen-repair/', { preview: true }).includes('href="/apple/iphone-15/battery-replacement/"'));
});

test('shop text is escaped', () => {
  C.save('faqs', { scope: 'device', scope_id: ip15.id, question: 'Is <script>alert(1)</script> safe?', answer: 'Yes "quoted" & fine' });
  const h = html('/apple/iphone-15/screen-repair/');
  assert.ok(!h.includes('<script>alert(1)'));
  assert.ok(h.includes('Is &lt;script&gt;alert(1)&lt;/script&gt; safe?'));
});

test('a service area shop shows its town, not its street', () => {
  C.updateShop({ service_area_only: true });
  assert.ok(!html('/contact/').includes('1 High St'));
  assert.ok(text(html('/contact/')).includes('Leeds'));
  C.updateShop({ service_area_only: false });
  assert.ok(html('/contact/').includes('1 High St'));
});

test('with stores in different towns, shop wide pages name no town', () => {
  const north = C.save('locations', { name: 'North', locality: 'York' });
  assert.match(html('/apple/iphone-15/screen-repair/'), /<h1>iPhone 15 screen repair<\/h1>/);
  const o = C.save('offers', { device_id: ip15.id, repair_type_id: screen.id, location_id: north.id, price_type: 'fixed', price: 189 });
  assert.match(html('/locations/north/apple/iphone-15/screen-repair/'), /<h1>iPhone 15 screen repair in York<\/h1>/);
  C.remove('offers', o.id);
  C.remove('locations', north.id);
  assert.match(html('/apple/iphone-15/screen-repair/'), /<h1>iPhone 15 screen repair in Leeds<\/h1>/);
});

test('the public site serves published pages only, with the parts mention', async () => {
  let r = await get('/apple/iphone-15/battery-replacement/');
  assert.equal(r.status, 404, 'a draft is not served');
  r = await get('/');
  assert.match(await r.text(), /not set up yet/, 'no published home page yet');
  publish('/');
  r = await get('/');
  const body = await r.text();
  assert.equal(r.status, 200);
  assert.match(body, /<h1>Fix It Fast: phone repair in Leeds<\/h1>/);
  assert.ok(verifyPage(body).ok);
  assert.ok(!/<script(?! type="application\/ld\+json")/i.test(body), 'public pages run no script; only a JSON-LD data block');
  assert.ok(r.headers.get('content-security-policy').includes("script-src 'self'"));
});

test('published pages are cached until the shop data or settings change', () => {
  publish('/apple/iphone-15/screen-repair/');
  const path = '/apple/iphone-15/screen-repair/';
  assert.equal(R.renderPublished(path, ORIGIN).cached, false);
  assert.equal(R.renderPublished(path, ORIGIN).cached, true);
  C.save('offers', { device_id: ip14.id, repair_type_id: battery.id, price_type: 'quote' });
  assert.equal(R.renderPublished(path, ORIGIN).cached, false, 'data change clears the cache');
  S.updateSettings({ site_name: 'Fix It Fast' });
  assert.equal(R.renderPublished(path, ORIGIN).cached, false, 'settings change clears the cache');
  assert.equal(R.renderPublished(path, 'http://other.example').cached, false);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM render_cache WHERE key LIKE 'https://fix.example%'").n, 0, 'one site address is kept');
  assert.equal(R.renderPublished('/apple/iphone-15/battery-replacement/', ORIGIN), null, 'drafts are not rendered for the public');
});

test('a theme that fails falls back to the built-in theme, still with the parts mention', () => {
  const broken = JSON.parse(JSON.stringify(BUNDLED.default));
  broken.layout = broken.layout.replace('{{@parts}}', '');
  const r = R.renderRow(pageAt('/apple/iphone-15/screen-repair/'), { origin: ORIGIN, theme: broken });
  assert.equal(r.fallback, true);
  assert.equal(r.theme, 'builtin');
  assert.ok(r.problems.length);
  assert.ok(verifyPage(r.html).ok);
  assert.match(r.html, /<h1>iPhone 15 screen repair in Leeds<\/h1>/);
});

test('the preview is noindex; published pages are not', () => {
  const id = pageAt('/apple/iphone-15/battery-replacement/').id;
  assert.match(R.previewPage(id, ORIGIN).html, /<meta name="robots" content="noindex">/);
  assert.ok(!html('/apple/iphone-15/screen-repair/').includes('noindex'));
  assert.equal(R.previewPage(999999, ORIGIN), null);
});

test('the theme setting accepts bundled themes only', () => {
  assert.equal(S.updateSettings({ theme: 'default' }).theme, 'default');
  assert.throws(() => S.updateSettings({ theme: 'parts-free' }), /theme is not valid/);
});
