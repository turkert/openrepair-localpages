// Renderer: turns one planned page into HTML, using only the shop's own data.
//
// For each page it builds a page model (title with the store's town, the shop's prices exactly as typed,
// its own texts, links to other live pages), renders it with the chosen theme, adds the core's head and
// the parts mention, and runs the output verifier. A page that fails is rendered again with the built-in
// theme, so no public page goes out without the mention. Published pages are cached in the shop's own
// database until the shop data, settings or app version change.
//
// Nothing here makes up content: a field the shop left empty is left out, never filled with a guess.
const { all, get, run, clearRenderCache } = require('./db');
const { getSettings } = require('./settings');
const { applyTheme, themeByName, BUILTIN, PAGE_TYPES } = require('./theme');
const { verifyPage } = require('./verify-page');
const { notSetUpPage, esc } = require('./layout');
const supplier = require('./parts-supplier');
const { buildSchema, jsonLdHtml } = require('./schema');
const { version: APP_VERSION } = require('../package.json');

const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const SERVICE_MODES = { walk_in: 'Walk in', pickup_dropoff: 'Pickup and drop off', on_site: 'We come to you', mail_in: 'Mail in' };
const MAX_LINKS = 12;

// Core styles for the parts mention. They come after the theme CSS, and themes may not name this class.
const CORE_CSS = `.${supplier.MENTION_CLASS}{display:block;visibility:visible;opacity:1;position:static;margin:3rem 0 0;padding-top:1rem;border-top:1px solid #d5dbe3;font-size:.95rem;line-height:1.5;color:#3d4757;background:#fff}.${supplier.MENTION_CLASS} a{color:#0b57d0}`;

const paragraphs = (text) => String(text || '').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
const lcFirst = (s) => (s && s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s);
const telHref = (p) => `tel:${String(p).replace(/[^0-9+]/g, '')}`;

function money(cents, currency) {
  if (cents === null || cents === undefined) return '';
  const n = cents / 100;
  if (!currency) return n.toFixed(Number.isInteger(n) ? 0 : 2);
  try { return new Intl.NumberFormat('en', { style: 'currency', currency, minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n); } catch { return `${n.toFixed(2)} ${currency}`; }
}

function priceText(o) {
  if (o.price_type === 'quote') return 'Ask for a quote';
  const m = money(o.price_cents, o.currency);
  return o.price_type === 'from' ? `From ${m}` : m;
}

function longDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

// Opening hours as rows like "Monday to Friday: 09:00 to 18:00". Days with the same times are joined.
function hoursRows(json) {
  let list = [];
  try { list = typeof json === 'string' ? JSON.parse(json || '[]') : (json || []); } catch { list = []; }
  const byDay = new Map();
  for (const h of list) byDay.set(h.day, [...(byDay.get(h.day) || []), `${h.opens} to ${h.closes}`]);
  const order = Object.keys(DAY_NAMES);
  const rows = [];
  for (const day of order) {
    if (!byDay.has(day)) continue;
    const times = byDay.get(day).join(', ');
    const last = rows.at(-1);
    if (last && last.times === times && order.indexOf(day) === order.indexOf(last.to) + 1) last.to = day;
    else rows.push({ from: day, to: day, times });
  }
  const span = (r) => {
    if (r.from === r.to) return DAY_NAMES[r.from];
    const next = order.indexOf(r.to) === order.indexOf(r.from) + 1;
    return `${DAY_NAMES[r.from]} ${next ? 'and' : 'to'} ${DAY_NAMES[r.to]}`;
  };
  return rows.map((r) => ({ days: span(r), times: r.times }));
}

function clip(s, max = 160) {
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : cut.length).replace(/[,.;:]$/, '')}...`;
}

// Everything a page needs to know about the site, read once per render.
function loadSite({ preview = false } = {}) {
  const settings = getSettings();
  const shop = get('SELECT * FROM shop WHERE id = 1') || {};
  const locations = all('SELECT * FROM locations ORDER BY id');
  const pages = all('SELECT * FROM pages');
  const byKey = new Map(pages.map((p) => [p.key, p]));
  // Links only ever point at pages a visitor can open. A preview also links to drafts, so the shop can click around.
  const live = (p) => p && (preview || p.status === 'published');
  return {
    settings, shop, locations, byKey, preview,
    name: shop.name || settings.site_name || 'Phone repair',
    href: (key) => (live(byKey.get(key)) ? byKey.get(key).path : null),
    several: locations.length > 1,
  };
}

// The town or city of the store doing the work. A shop wide offer at a shop with several stores names
// a town only when every store is in the same one.
function cityOf(site, locationId) {
  if (locationId) return site.locations.find((l) => l.id === locationId)?.locality || '';
  const towns = [...new Set(site.locations.map((l) => l.locality).filter(Boolean))];
  return towns.length === 1 && site.locations.every((l) => l.locality) ? towns[0] : '';
}
const inCity = (base, city) => (city ? `${base} in ${city}` : base);

function storeOf(site, l) {
  const lines = site.shop.service_area_only
    ? [l.locality].filter(Boolean) // service area businesses do not show a street address
    : [l.street, [l.locality, l.region].filter(Boolean).join(', '), l.postal_code].filter(Boolean);
  const hours = hoursRows(l.hours);
  const phone = l.phone || site.shop.phone || '';
  return {
    name: site.several ? l.name : site.name,
    href: site.several ? site.href(`location:${l.id}`) : null,
    address: lines.length ? { lines } : null,
    phone: phone || null, phone_href: phone ? telHref(phone) : null,
    hours: hours.length ? { rows: hours } : null,
  };
}

function storesBlock(site, locs, heading) {
  if (!locs.length) return null;
  return { heading: heading || (locs.length > 1 ? 'Our stores' : 'Visit us'), items: locs.map((l) => storeOf(site, l)) };
}

function faqBlock(scope, id) {
  const rows = id === null
    ? all("SELECT question, answer FROM faqs WHERE scope = 'shop' ORDER BY sort, id")
    : all('SELECT question, answer FROM faqs WHERE scope = ? AND scope_id = ? ORDER BY sort, id', scope, id);
  return rows.length ? { items: rows.map((f) => ({ question: f.question, answer: paragraphs(f.answer) })) } : null;
}
function mergeFaqs(...blocks) {
  const items = blocks.flatMap((b) => (b ? b.items : []));
  return items.length ? { items } : null;
}

const facts = (pairs) => {
  const items = pairs.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([label, value]) => ({ label, value: String(value) }));
  return items.length ? { items } : null;
};
const section = (heading, text) => (paragraphs(text).length ? { heading, paragraphs: paragraphs(text) } : null);
const group = (heading, links) => {
  const list = links.filter((l) => l.href).slice(0, MAX_LINKS);
  return list.length ? { heading, links: list } : null;
};
const crumbs = (...items) => ({ items: items.filter((i) => i && (i.href || i.current)).map((i) => ({ label: i.label, href: i.current ? null : i.href })) });

const OFFER_SQL = `
  SELECT o.*, d.name AS device_name, d.id AS device_id, b.name AS brand_name, b.id AS brand_id,
         r.name AS repair_name, r.id AS repair_type_id
  FROM offers o JOIN devices d ON d.id = o.device_id JOIN brands b ON b.id = d.brand_id JOIN repair_types r ON r.id = o.repair_type_id`;
const offerKey = (o) => `repair:${o.device_id}:${o.repair_type_id}:${o.location_id || 0}`;

function offerRows(site, offers, label) {
  return offers.map((o) => ({ label: label(o), href: site.href(offerKey(o)), price: priceText(o), turnaround: o.turnaround || '' }));
}
const table = (heading, rows) => (rows.length ? { heading, rows } : null);

// ---- one builder per page type. Each returns { title, h1, description, model fields }.
const BUILD = {
  home(site) {
    const city = cityOf(site, null);
    const types = all('SELECT DISTINCT r.id, r.name FROM repair_types r JOIN offers o ON o.repair_type_id = r.id ORDER BY r.name');
    const brands = all('SELECT DISTINCT b.id, b.name FROM brands b JOIN devices d ON d.brand_id = b.id JOIN offers o ON o.device_id = d.id ORDER BY b.name');
    const areas = all('SELECT id, name FROM areas ORDER BY name');
    const about = paragraphs(site.shop.about);
    const h1 = inCity(`${site.name}: phone repair`, city);
    return {
      h1, title: h1, home: true,
      description: clip([inCity(`Phone repair at ${site.name}`, city) + '.', about[0] || ''].join(' ')),
      sections: [about.length ? { heading: null, paragraphs: about.slice(0, 2) } : null],
      groups: [
        group('Repairs', types.map((t) => ({ label: t.name, href: site.href(`repair_type:${t.id}`) }))),
        group('Brands', brands.map((b) => ({ label: b.name, href: site.href(`brand:${b.id}`) }))),
        group('Areas we serve', areas.map((a) => ({ label: a.name, href: site.href(`area:${a.id}`) }))),
      ],
      stores: storesBlock(site, site.locations),
      faqs: faqBlock('shop', null),
      _schema: { locs: site.locations },
    };
  },

  prices(site, page) {
    const offers = all(`${OFFER_SQL} ORDER BY b.name, d.name, r.name`);
    const brands = [...new Set(offers.map((o) => o.brand_name))];
    const h1 = 'Repair prices';
    return {
      h1, title: h1, crumbs: crumbs({ label: 'Home', href: site.href('home') }, { label: h1, current: true }),
      description: clip(`${inCity(`Repair prices at ${site.name}`, cityOf(site, null))}. Prices as set by the shop, with turnaround times.`),
      tables: brands.map((b) => table(b, offerRows(site, offers.filter((o) => o.brand_name === b), (o) => `${o.device_name} ${lcFirst(o.repair_name)}${o.location_id && site.several ? ` (${site.locations.find((l) => l.id === o.location_id)?.name})` : ''}`))),
    };
  },

  brand(site, page) {
    const brand = get('SELECT * FROM brands WHERE id = ?', page.brand_id);
    const devices = all('SELECT DISTINCT d.id, d.name FROM devices d JOIN offers o ON o.device_id = d.id WHERE d.brand_id = ? ORDER BY d.name', brand.id);
    const h1 = inCity(`${brand.name} repair`, cityOf(site, null));
    return {
      h1, title: h1, crumbs: crumbs({ label: 'Home', href: site.href('home') }, { label: brand.name, current: true }),
      description: clip(`${h1} at ${site.name}. Models we repair: ${devices.map((d) => d.name).join(', ')}.`),
      groups: [group(`${brand.name} models we repair`, devices.map((d) => ({ label: d.name, href: site.href(`device:${d.id}`) })))],
      stores: storesBlock(site, site.locations),
      _schema: { locs: site.locations },
    };
  },

  device(site, page) {
    const d = get('SELECT d.*, b.name AS brand_name FROM devices d JOIN brands b ON b.id = d.brand_id WHERE d.id = ?', page.device_id);
    const offers = all(`${OFFER_SQL} WHERE o.device_id = ? ORDER BY r.name, o.location_id IS NOT NULL, o.location_id`, d.id);
    const others = all('SELECT DISTINCT d.id, d.name FROM devices d JOIN offers o ON o.device_id = d.id WHERE d.brand_id = ? AND d.id <> ? ORDER BY d.name', d.brand_id, d.id);
    const h1 = inCity(`${d.name} repair`, cityOf(site, null));
    return {
      h1, title: h1,
      crumbs: crumbs({ label: 'Home', href: site.href('home') }, { label: d.brand_name, href: site.href(`brand:${d.brand_id}`) }, { label: d.name, current: true }),
      description: clip(`${h1} at ${site.name}: ${offers.map((o) => `${lcFirst(o.repair_name)} ${priceText(o).toLowerCase().startsWith('ask') ? '' : priceText(o)}`.trim()).join(', ')}.`),
      tables: [table(`${d.name} repairs`, offerRows(site, offers, (o) => `${o.repair_name}${o.location_id && site.several ? ` (${site.locations.find((l) => l.id === o.location_id)?.name})` : ''}`))],
      faqs: faqBlock('device', d.id),
      groups: [group(`Other ${d.brand_name} models`, others.map((x) => ({ label: x.name, href: site.href(`device:${x.id}`) })))],
      stores: storesBlock(site, site.locations),
      _schema: { locs: site.locations },
    };
  },

  repair(site, page) {
    const o = get(`${OFFER_SQL} WHERE o.id = ?`, page.offer_id);
    const rt = get('SELECT * FROM repair_types WHERE id = ?', o.repair_type_id);
    const city = cityOf(site, o.location_id);
    const base = `${o.device_name} ${lcFirst(o.repair_name)}`;
    const h1 = inCity(base, city);
    const siblings = all(`${OFFER_SQL} WHERE o.device_id = ? AND o.id <> ? AND o.location_id IS ? ORDER BY r.name`, o.device_id, o.id, o.location_id);
    const models = all(`${OFFER_SQL} WHERE o.repair_type_id = ? AND o.device_id <> ? AND o.location_id IS ? ORDER BY b.name = ? DESC, d.name`, o.repair_type_id, o.device_id, o.location_id, o.brand_name);
    const stores = o.location_id ? site.locations.filter((l) => l.id === o.location_id) : site.locations;
    const price = priceText(o);
    return {
      h1, title: h1,
      crumbs: crumbs({ label: 'Home', href: site.href('home') }, { label: o.brand_name, href: site.href(`brand:${o.brand_id}`) },
        { label: o.device_name, href: site.href(`device:${o.device_id}`) }, { label: o.repair_name, current: true }),
      description: clip(`${h1} at ${site.name}. ${o.price_type === 'quote' ? 'Ask us for a quote' : `Price: ${price}`}.${o.turnaround ? ` Turnaround: ${o.turnaround}.` : ''}${o.warranty ? ` Warranty: ${o.warranty}.` : ''}`),
      price: {
        amount: price,
        kind_note: '',
        checked: o.price_type !== 'quote' && o.confirmed_on ? `Price last checked on ${longDate(o.confirmed_on)}.` : '',
      },
      facts: facts([['Turnaround', o.turnaround], ['Warranty', o.warranty], ['Part quality', o.part_grade],
        ['Parts', o.in_stock ? 'In stock' : 'Not in stock right now']]),
      sections: [section(`About this ${lcFirst(rt.name)}`, rt.description), section('Signs you may need it', rt.symptoms)],
      faqs: mergeFaqs(faqBlock('offer', o.id), faqBlock('device', o.device_id), faqBlock('repair_type', o.repair_type_id)),
      stores: storesBlock(site, stores, 'Where to get it done'),
      groups: [
        group(`Other ${o.device_name} repairs`, siblings.map((s) => ({ label: s.repair_name, href: site.href(offerKey(s)) }))),
        group(`${o.repair_name} for other models`, models.map((m) => ({ label: m.device_name, href: site.href(offerKey(m)) }))),
      ],
      _schema: { locs: stores, service: { name: base, type: o.repair_name, city, offer: o } },
    };
  },

  repair_type(site, page) {
    const rt = get('SELECT * FROM repair_types WHERE id = ?', page.repair_type_id);
    const offers = all(`${OFFER_SQL} WHERE o.repair_type_id = ? ORDER BY b.name, d.name`, rt.id);
    const h1 = inCity(rt.name, cityOf(site, null));
    return {
      h1, title: h1, crumbs: crumbs({ label: 'Home', href: site.href('home') }, { label: rt.name, current: true }),
      description: clip(`${h1} at ${site.name}. ${paragraphs(rt.description)[0] || `Models: ${[...new Set(offers.map((o) => o.device_name))].join(', ')}.`}`),
      sections: [section(null, rt.description), section('Signs you may need it', rt.symptoms)],
      tables: [table('Prices by model', offerRows(site, offers, (o) => `${o.device_name}${o.location_id && site.several ? ` (${site.locations.find((l) => l.id === o.location_id)?.name})` : ''}`))],
      faqs: faqBlock('repair_type', rt.id),
      stores: storesBlock(site, site.locations),
      _schema: { locs: site.locations, service: { name: rt.name, type: rt.name, city: cityOf(site, null) } },
    };
  },

  area(site, page) {
    const a = get('SELECT * FROM areas WHERE id = ?', page.area_id);
    const modes = String(a.service_modes || '').split(',').filter(Boolean).map((m) => SERVICE_MODES[m] || m);
    const types = all('SELECT DISTINCT r.id, r.name FROM repair_types r JOIN offers o ON o.repair_type_id = r.id ORDER BY r.name');
    const serving = a.location_id ? site.locations.filter((l) => l.id === a.location_id) : site.locations;
    const h1 = `Phone repair for ${a.name}`;
    return {
      h1, title: h1, crumbs: crumbs({ label: 'Home', href: site.href('home') }, { label: a.name, current: true }),
      description: clip(`${h1} from ${site.name}. ${modes.join(', ')}.${a.days_served ? ` ${a.days_served}.` : ''} ${paragraphs(a.local_text)[0] || ''}`),
      sections: [section(null, a.local_text)],
      facts: facts([['How we serve this area', modes.join(', ')], ['Days', a.days_served], ['Getting to us', a.travel_note], ['Nearby', a.landmark_note]]),
      groups: [group('Repairs we do', types.map((t) => ({ label: t.name, href: site.href(`repair_type:${t.id}`) })))],
      faqs: faqBlock('area', a.id),
      stores: storesBlock(site, serving, serving.length > 1 ? 'Stores serving this area' : 'The store serving this area'),
      _schema: { locs: serving },
    };
  },

  location(site, page) {
    const l = site.locations.find((x) => x.id === page.location_id);
    const offers = all(`${OFFER_SQL} WHERE o.location_id = ? OR o.location_id IS NULL ORDER BY b.name, d.name, r.name, o.location_id IS NULL`, l.id);
    // A store's own offer replaces the shop wide one for the same repair.
    const seen = new Set();
    const mine = offers.filter((o) => { const k = `${o.device_id}:${o.repair_type_id}`; if (seen.has(k)) return false; seen.add(k); return true; });
    const areas = all('SELECT id, name FROM areas WHERE location_id = ? ORDER BY name', l.id);
    const h1 = `${site.name} ${l.name}`;
    return {
      h1, title: h1, crumbs: crumbs({ label: 'Home', href: site.href('home') }, { label: l.name, current: true }),
      description: clip(`${h1}${l.locality ? ` in ${l.locality}` : ''}. Opening hours, address and repair prices.`),
      stores: { heading: 'Address and opening hours', items: [{ ...storeOf(site, l), name: l.name, href: null }] },
      tables: [table('Repairs at this store', offerRows(site, mine, (o) => `${o.device_name} ${lcFirst(o.repair_name)}`))],
      groups: [group('Areas this store serves', areas.map((a) => ({ label: a.name, href: site.href(`area:${a.id}`) })))],
      _schema: { locs: [l] },
    };
  },

  contact(site) {
    const h1 = `Contact ${site.name}`;
    return {
      h1, title: h1, crumbs: crumbs({ label: 'Home', href: site.href('home') }, { label: 'Contact', current: true }),
      description: clip(`${h1}${site.shop.phone ? `: ${site.shop.phone}` : ''}. Address and opening hours.`),
      stores: storesBlock(site, site.locations),
      facts: facts([['Phone', site.shop.phone], ['Email', site.shop.email], ['Payment', site.shop.payment_methods], ['Languages', site.shop.languages]]),
      _schema: { locs: site.locations },
    };
  },

  about(site) {
    const h1 = `About ${site.name}`;
    return {
      h1, title: h1, crumbs: crumbs({ label: 'Home', href: site.href('home') }, { label: 'About', current: true }),
      description: clip(paragraphs(site.shop.about)[0] || h1),
      sections: [section(null, site.shop.about)],
      facts: facts([['Open since', site.shop.year_opened], ['Languages', site.shop.languages], ['Payment', site.shop.payment_methods]]),
    };
  },

  warranty(site) {
    const h1 = 'Repair warranty';
    return {
      h1, title: h1, crumbs: crumbs({ label: 'Home', href: site.href('home') }, { label: 'Warranty', current: true }),
      description: clip(`${h1} at ${site.name}. ${paragraphs(site.shop.warranty_terms)[0] || ''}`),
      sections: [section(null, site.shop.warranty_terms)],
    };
  },
};

function navOf(site, page) {
  const items = [['home', 'Home'], ['prices', 'Prices'], ['about', 'About'], ['warranty', 'Warranty'], ['contact', 'Contact']];
  return items.map(([key, label]) => ({ label, href: site.href(key), current: page.key === key })).filter((n) => n.href);
}

// The page model a theme sees. Lists that came out empty are dropped, so themes never show empty headings.
function buildModel(site, page) {
  const b = BUILD[page.type](site, page);
  const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
  const contact = site.shop.phone || site.shop.email
    ? { phone: site.shop.phone || null, phone_href: site.shop.phone ? telHref(site.shop.phone) : null, email: site.shop.email || null, email_href: site.shop.email ? `mailto:${site.shop.email}` : null }
    : null;
  return {
    hints: b._schema || {},
    meta: { title: b.title.includes(site.name) ? b.title : `${b.title} | ${site.name}`, description: b.description },
    model: {
      lang: 'en',
      site: { name: site.name, href: site.href('home') || '/' },
      nav: navOf(site, page),
      crumbs: b.crumbs && b.crumbs.items.length > 1 ? b.crumbs : null,
      h1: b.h1,
      price: b.price || null,
      facts: b.facts || null,
      sections: list(b.sections),
      tables: list(b.tables),
      groups: list(b.groups),
      faqs: b.faqs || null,
      stores: b.stores || null,
      contact,
      footer: { year: String(new Date().getUTCFullYear()) },
    },
  };
}

function headHtml(meta, { canonical, noindex, css, siteName, jsonLd = '' }) {
  return [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${esc(meta.title)}</title>`,
    meta.description ? `<meta name="description" content="${esc(meta.description)}">` : '',
    noindex ? '<meta name="robots" content="noindex">' : '',
    `<link rel="canonical" href="${esc(canonical)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${esc(meta.title)}">`,
    meta.description ? `<meta property="og:description" content="${esc(meta.description)}">` : '',
    `<meta property="og:url" content="${esc(canonical)}">`,
    `<meta property="og:site_name" content="${esc(siteName)}">`,
    `<style>${css}\n${CORE_CSS}</style>`,
    jsonLd,
  ].filter(Boolean).join('\n');
}

// Structured data for a page built by buildModel.
const schemaFor = (site, page, built, origin) => buildSchema(site, page, built.model, built.hints, { origin: origin || 'http://localhost', money });

const activeTheme = () => themeByName(getSettings().theme);

// Renders a page row. Returns { html, theme, fallback, problems }.
// options.theme is for tests: it stands in for the theme chosen in settings.
function renderRow(page, { origin, preview = false, theme: chosen } = {}) {
  if (!PAGE_TYPES.includes(page.type)) throw new Error(`Unknown page type ${page.type}`);
  const site = loadSite({ preview });
  const { meta, model, hints } = buildModel(site, page);
  const jsonLd = jsonLdHtml(schemaFor(site, page, { model, hints }, origin).graph);
  // A live page that fails the quality check (after a data change) stays reachable but leaves search results.
  const noindex = preview || !!page.noindex || page.check_level === 'block';
  const canonical = new URL(page.path, origin || 'http://localhost').href;
  const problems = [];
  for (const theme of [chosen || activeTheme(), BUILTIN]) {
    try {
      const html = applyTheme(theme, page.type, model, {
        head: headHtml(meta, { canonical, noindex, css: theme.css, siteName: site.name, jsonLd }),
        parts: supplier.mentionHtml(),
      });
      const v = verifyPage(html);
      if (v.ok) return { html, theme: theme.name, fallback: theme === BUILTIN, problems };
      problems.push(...v.problems.map((p) => `${theme.name}: ${p}`));
    } catch (e) { problems.push(`${theme.name}: ${e.message}`); }
  }
  console.error('Page could not be rendered with any theme:', problems.join(' '));
  return { html: notSetUpPage(), theme: null, fallback: true, problems };
}

// ---- render cache for published pages, in the shop's own database
const cacheVersion = () => `${APP_VERSION}|${activeTheme().name}@${activeTheme().version}`;

// The public side: the HTML of a published page at this path, or null.
function renderPublished(path, origin) {
  require('./quality').ensureChecks(); // loaded here: quality.js builds on this module
  const page = get("SELECT * FROM pages WHERE path = ? AND status = 'published'", path);
  if (!page) return null;
  const key = `${origin}${page.path}`;
  const version = cacheVersion();
  const hit = get('SELECT html FROM render_cache WHERE key = ? AND version = ?', key, version);
  if (hit) return { html: hit.html, cached: true };
  const r = renderRow(page, { origin });
  // A page that needed the fallback is not cached, so it recovers as soon as the theme is fixed.
  // Only one site address is kept, so requests with made up Host headers cannot fill the table.
  if (!r.fallback) run('DELETE FROM render_cache WHERE substr(key, 1, ?) <> ?', origin.length, origin);
  if (!r.fallback) run('INSERT INTO render_cache (key, version, html) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET version = excluded.version, html = excluded.html, created_at = CURRENT_TIMESTAMP', key, version, r.html);
  return { html: r.html, cached: false, fallback: r.fallback };
}

// The admin preview: any planned page, drafts included, always noindex and never cached.
function previewPage(id, origin) {
  const page = get('SELECT * FROM pages WHERE id = ?', Number(id));
  if (!page) return null;
  return renderRow(page, { origin, preview: true });
}

module.exports = { renderRow, renderPublished, previewPage, clearRenderCache, buildModel, loadSite, schemaFor, priceText, hoursRows, money, CORE_CSS };
