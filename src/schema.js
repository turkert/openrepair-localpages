// Structured data (JSON-LD) for public pages, built only from what the page shows.
//
// Rules (see the schema build note in docs/PRODUCT.md):
// - One LocalBusiness per store shown on the page, with a stable @id, so Service blocks point to it.
//   The type is the shop's choice in settings (MobilePhoneStore by default).
// - A service area shop gets no street address in the markup, just as the page shows none.
// - Prices only where the shop typed them, with the currency; quote on request gives no Offer.
// - No review or aggregateRating markup: Google treats a business marking up its own reviews as self-serving.
// - FAQPage markup only when the shop turns it on (Google limits FAQ results to government and health sites).
// - The parts supplier never appears here. The schema describes the shop; the one visible mention is the placement.
//
// Every builder also returns the visible strings its values come from. The quality check confirms each one
// is on the page, so the markup can never claim something a visitor cannot see.
const BUSINESS_TYPES = Object.freeze(['MobilePhoneStore', 'ElectronicsStore', 'LocalBusiness']);
const DAYS = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
// Words that must never show up as keys in the markup (checked by tests as well).
const FORBIDDEN_KEYS = Object.freeze(['review', 'aggregateRating', 'sponsor', 'brand', 'manufacturer', 'seller']);

const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const time = (t) => (/^\d{2}:\d{2}$/.test(t) ? `${t}:00` : t);

function hoursSpec(json) {
  let list = [];
  try { list = typeof json === 'string' ? JSON.parse(json || '[]') : (json || []); } catch { list = []; }
  const groups = new Map();
  for (const h of list) {
    if (!DAYS[h.day] || !h.opens || !h.closes) continue;
    const k = `${h.opens}|${h.closes}`;
    if (!groups.has(k)) groups.set(k, { opens: h.opens, closes: h.closes, days: [] });
    groups.get(k).days.push(DAYS[h.day]);
  }
  return [...groups.values()].map((g) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: g.days, opens: time(g.opens), closes: time(g.closes) }));
}

const locationId = (origin, l) => `${origin}/#location-${l.slug}`;

function business(site, l, origin, visible) {
  const type = BUSINESS_TYPES.includes(site.settings.business_type) ? site.settings.business_type : BUSINESS_TYPES[0];
  const phone = l.phone || site.shop.phone || '';
  const page = site.several ? site.href(`location:${l.id}`) : null;
  const out = { '@type': type, '@id': locationId(origin, l), name: site.name, url: new URL(page || site.href('home') || '/', origin).href };
  visible.push(site.name);
  if (phone) { out.telephone = phone; visible.push(phone); }
  if (site.shop.service_area_only) {
    if (filled(l.locality)) { out.areaServed = { '@type': 'City', name: l.locality }; visible.push(l.locality); }
  } else if (filled(l.street) || filled(l.locality)) {
    const a = { '@type': 'PostalAddress' };
    for (const [k, col] of [['streetAddress', 'street'], ['addressLocality', 'locality'], ['addressRegion', 'region'], ['postalCode', 'postal_code']]) {
      if (filled(l[col])) { a[k] = l[col]; visible.push(l[col]); }
    }
    if (filled(l.country)) a.addressCountry = l.country; // a code, not text a visitor reads
    out.address = a;
    if (l.latitude !== null && l.latitude !== undefined && l.longitude !== null && l.longitude !== undefined) {
      out.geo = { '@type': 'GeoCoordinates', latitude: l.latitude, longitude: l.longitude };
    }
  }
  const hours = hoursSpec(l.hours);
  if (hours.length) {
    out.openingHoursSpecification = hours;
    for (const h of hours) visible.push(`${h.opens.slice(0, 5)} to ${h.closes.slice(0, 5)}`);
  }
  return out;
}

// Returns { graph, visible }: the JSON-LD object (or null) and the strings the page must show.
// hints come from the renderer's page builder: the stores shown and, for service pages, the service.
function buildSchema(site, page, model, hints = {}, { origin = 'http://localhost', money } = {}) {
  const graph = [];
  const visible = [];
  const canonical = new URL(page.path, origin).href;

  if (page.type === 'home') {
    graph.push({ '@type': 'WebSite', '@id': `${origin}/#website`, name: site.name, url: new URL('/', origin).href });
    visible.push(site.name);
  }
  const locs = hints.locs || [];
  for (const l of locs) graph.push(business(site, l, origin, visible));

  const s = hints.service;
  if (s) {
    const svc = { '@type': 'Service', '@id': `${canonical}#service`, name: s.name, serviceType: s.type, url: canonical };
    visible.push(s.name, s.type);
    if (locs.length) svc.provider = locs.map((l) => ({ '@id': locationId(origin, l) }));
    if (s.city) { svc.areaServed = { '@type': 'City', name: s.city }; visible.push(s.city); }
    const o = s.offer;
    if (o && o.price_type !== 'quote' && o.price_cents !== null && filled(o.currency)) {
      const amount = (o.price_cents / 100).toFixed(2);
      svc.offers = o.price_type === 'from'
        ? { '@type': 'Offer', priceCurrency: o.currency, priceSpecification: { '@type': 'PriceSpecification', minPrice: amount, priceCurrency: o.currency } }
        : { '@type': 'Offer', price: amount, priceCurrency: o.currency };
      if (money) visible.push(money(o.price_cents, o.currency));
    }
    graph.push(svc);
  }

  if (model.crumbs && model.crumbs.items.length > 1) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: model.crumbs.items.map((c, i) => ({
        '@type': 'ListItem', position: i + 1, name: c.label, ...(c.href ? { item: new URL(c.href, origin).href } : {}),
      })),
    });
    visible.push(...model.crumbs.items.map((c) => c.label));
  }

  if (site.settings.faq_markup === 'on' && model.faqs && model.faqs.items.length) {
    graph.push({
      '@type': 'FAQPage', '@id': `${canonical}#faq`,
      mainEntity: model.faqs.items.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer.join('\n\n') } })),
    });
    visible.push(...model.faqs.items.map((q) => q.question));
  }

  return { graph: graph.length ? { '@context': 'https://schema.org', '@graph': graph } : null, visible: [...new Set(visible.filter(filled))] };
}

// JSON-LD as a script block. "<", ">" and "&" are escaped so shop text can never close the tag.
function jsonLdHtml(graph) {
  if (!graph) return '';
  const json = JSON.stringify(graph).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<script type="application/ld+json">${json}</script>`;
}

// Every string in a page model, as one lowercase text, for the visible check.
function modelText(model) {
  const out = [];
  const walk = (v) => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(model);
  return out.join(' \n ').replace(/\s+/g, ' ').toLowerCase();
}

// The strings in the markup that the page does not show. Empty means the markup matches the page.
function notVisible(visible, model) {
  const text = modelText(model);
  return visible.filter((v) => !text.includes(String(v).replace(/\s+/g, ' ').trim().toLowerCase()));
}

// Keys anywhere in the graph that must never be there (reviews, ratings, supplier style properties).
function forbiddenKeys(graph) {
  const found = [];
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (FORBIDDEN_KEYS.includes(k)) found.push(k); walk(x); }
  };
  walk(graph);
  return found;
}

module.exports = { BUSINESS_TYPES, FORBIDDEN_KEYS, buildSchema, jsonLdHtml, notVisible, forbiddenKeys, hoursSpec };
