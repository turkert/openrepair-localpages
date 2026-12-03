// Quality check: decides which planned pages are good enough to be indexed by search engines.
//
// Every page gets a level (pass, warn or block), a score and a plain to-do list for the shop
// ("Add a turnaround time for this repair."). A page with a block can only go live as noindex, so
// nothing thin or near-duplicate reaches search engines (AGENTS.md rule 4). Warnings never stop a page.
//
// The check reads the same page model the renderer uses, so it judges what a visitor would see.
// Checks run for the whole site at once, because some rules compare pages with each other
// (unique titles, near-duplicate text, links pointing at a page). Any change to shop data or settings
// marks the results stale; they are worked out again the next time they are needed.
const { all, get, run, tx, kvGet, kvSet, audit, clearRenderCache } = require('./db');
const { buildModel, loadSite, schemaFor } = require('./render');
const { notVisible, forbiddenKeys } = require('./schema');
const { AppError } = require('./errors');

const LIMITS = Object.freeze({
  REPAIR_FACTS: 4, // real facts from the shop on a repair page
  AREA_FIELDS: 3, // local detail fields filled on an area page
  AREA_TEXT_WORDS: 40, // words of the shop's own text about an area
  SIMILAR_BLOCK: 0.8, // share of 5 word runs two pages have in common
  SIMILAR_WARN: 0.6,
  PRICE_AGE_DAYS: 180,
  MAX_AREAS: 20,
  MIN_INBOUND: 2,
  TITLE_CHARS: 60,
});
// Pages that carry their own content. Home, price list, brand hubs and the one-off pages are
// navigation or appear once per site, so they are not compared for near-duplicate text.
const COMPARED = Object.freeze(['repair', 'device', 'repair_type', 'area', 'location']);
// Page types whose model can show FAQs, so "add a question" is advice the shop can follow.
const FAQ_TYPES = Object.freeze(['home', 'device', 'repair', 'repair_type', 'area']);
const STALE_KEY = 'quality_stale';

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';

// The visible main content of a page: everything except navigation, link lists, store details and footer,
// which are the same on many pages by design.
function mainText(model) {
  const out = [model.h1];
  if (model.price) out.push(model.price.amount, model.price.checked);
  for (const f of model.facts?.items || []) out.push(f.label, f.value);
  for (const s of model.sections) out.push(s.heading, ...s.paragraphs);
  for (const t of model.tables) { out.push(t.heading); for (const r of t.rows) out.push(r.label, r.price, r.turnaround); }
  for (const q of model.faqs?.items || []) out.push(q.question, ...q.answer);
  return out.filter(Boolean).join(' ');
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Names from the shop's own tables, longest first. Masking them stops "iPhone 14" and "iPhone 15"
// pages with the same text from looking different just because the model name changed.
function nameMasker(site) {
  const names = new Set([site.name, site.shop.name, site.settings.site_name]);
  for (const t of ['brands', 'devices', 'repair_types', 'areas']) for (const r of all(`SELECT name FROM ${t}`)) names.add(r.name);
  for (const l of site.locations) [l.name, l.locality, l.region].forEach((n) => names.add(n));
  const list = [...names].filter((n) => filled(n)).map((n) => n.toLowerCase().trim()).sort((a, b) => b.length - a.length);
  const re = list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map(escRe).join('|')})(?![\\p{L}\\p{N}])`, 'gu') : null;
  return (text) => {
    let s = String(text).toLowerCase();
    if (re) s = s.replace(re, ' xname ');
    return s.replace(/\p{N}+(?:[.,:]\p{N}+)*/gu, ' xnum ').replace(/[^\p{L}\p{N}\s]+/gu, ' ').split(/\s+/).filter(Boolean);
  };
}

function shingles(tokens, n = 5) {
  const set = new Set();
  if (!tokens.length) return set;
  if (tokens.length < n) { set.add(tokens.join(' ')); return set; }
  for (let i = 0; i <= tokens.length - n; i++) set.add(tokens.slice(i, i + n).join(' '));
  return set;
}

// For each page the most similar other page (Jaccard over 5 word runs), using an index of runs so a
// shop with hundreds of pages is not compared pair by pair.
function mostSimilar(sets) {
  const index = new Map();
  sets.forEach((s, i) => { for (const sh of s) { if (!index.has(sh)) index.set(sh, []); index.get(sh).push(i); } });
  return sets.map((s, i) => {
    const common = new Map();
    for (const sh of s) for (const j of index.get(sh)) if (j !== i) common.set(j, (common.get(j) || 0) + 1);
    let best = { index: -1, score: 0 };
    for (const [j, n] of common) {
      const score = n / (s.size + sets[j].size - n);
      if (score > best.score) best = { index: j, score };
    }
    return best;
  });
}

function daysSince(iso, now) {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) ? Infinity : Math.floor((now - t) / 86400000);
}

// Strings in the model that show a template or code slip instead of shop content.
const PLACEHOLDER = /\{\{|\}\}|\bundefined\b|\bNaN\b|\[object Object\]/;
function placeholders(model) {
  const bad = [];
  const walk = (v) => {
    if (typeof v === 'string') { if (PLACEHOLDER.test(v)) bad.push(v.slice(0, 60)); } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(model);
  return bad;
}

function shopProblems(site) {
  const out = [];
  if (!filled(site.shop.name)) out.push('Add your shop name in the shop details.');
  if (!filled(site.shop.phone) && !site.locations.some((l) => filled(l.phone))) out.push('Add a phone number for the shop or a store.');
  const street = site.locations.some((l) => filled(l.street) && filled(l.locality));
  const serviceArea = !!site.shop.service_area_only && (site.locations.some((l) => filled(l.locality)) || get('SELECT COUNT(*) AS n FROM areas').n > 0);
  if (!street && !serviceArea) out.push('Add a store with a street address and town, or mark the shop as service area only and add the areas you serve.');
  return out;
}

// Real facts the shop gave about one repair. "In stock" is not counted: it is on by default.
function repairFacts(page) {
  const o = get('SELECT * FROM offers WHERE id = ?', page.offer_id);
  const rt = get('SELECT description, symptoms FROM repair_types WHERE id = ?', o.repair_type_id);
  const faqs = get(`SELECT COUNT(*) AS n FROM faqs WHERE (scope = 'offer' AND scope_id = ?) OR (scope = 'device' AND scope_id = ?)
    OR (scope = 'repair_type' AND scope_id = ?)`, o.id, o.device_id, o.repair_type_id).n;
  const have = { price: o.price_type !== 'quote', turnaround: filled(o.turnaround), warranty: filled(o.warranty), part_grade: filled(o.part_grade),
    description: filled(rt.description), symptoms: filled(rt.symptoms), faq: faqs > 0 };
  return { offer: o, have, count: Object.values(have).filter(Boolean).length };
}

function checkAll({ now = Date.now() } = {}) {
  const site = loadSite({ preview: true }); // as if every page were live, so links between drafts count
  const pages = all('SELECT * FROM pages ORDER BY id');
  const mask = nameMasker(site);
  const shopIssues = shopProblems(site);
  const areaCount = get('SELECT COUNT(*) AS n FROM areas').n;

  const rows = pages.map((page) => {
    const items = [];
    const block = (rule, message) => items.push({ level: 'block', rule, message });
    const warn = (rule, message) => items.push({ level: 'warn', rule, message });
    let built;
    try { built = buildModel(site, page); } catch (e) { block('render', `This page could not be built: ${e.message}`); }
    return { page, items, block, warn, built };
  });

  // Links from other pages, counted once per linking page.
  const inbound = new Map();
  for (const r of rows) {
    if (!r.built) continue;
    const m = r.built.model;
    const hrefs = new Set([...m.nav, ...(m.crumbs?.items || []), ...m.groups.flatMap((g) => g.links), ...m.tables.flatMap((t) => t.rows),
      ...(m.stores?.items || [])].map((x) => x.href).filter(Boolean));
    if (m.site.href) hrefs.add(m.site.href);
    hrefs.delete(r.page.path);
    for (const h of hrefs) inbound.set(h, (inbound.get(h) || 0) + 1);
  }

  const count = (key) => { const m = new Map(); rows.forEach((r) => { const k = r.built && key(r.built); if (k) m.set(k, [...(m.get(k) || []), r.page.path]); }); return m; };
  const titles = count((b) => b.meta.title.toLowerCase());
  const h1s = count((b) => b.model.h1.toLowerCase());
  const descriptions = count((b) => (b.meta.description || '').toLowerCase());
  const others = (map, key, path) => (map.get(key) || []).filter((p) => p !== path);

  const compared = rows.filter((r) => r.built && COMPARED.includes(r.page.type));
  const sets = compared.map((r) => shingles(mask(mainText(r.built.model))));
  const similar = new Map(mostSimilar(sets).map((b, i) => [compared[i], b.index < 0 ? null : { path: compared[b.index].page.path, score: b.score }]));

  for (const r of rows) {
    const { page, block, warn, built } = r;
    for (const m of shopIssues) block('shop_details', m);
    if (built) {
      const { meta, model } = built;
      const bad = placeholders({ meta, model });
      if (bad.length) block('placeholder', `Some text on this page looks unfinished: "${bad[0]}". Check the shop data it comes from.`);
      if (!filled(model.h1) || !filled(meta.title)) block('title', 'This page has no title. Check the names it is built from.');
      const sameTitle = others(titles, meta.title.toLowerCase(), page.path);
      if (sameTitle.length) block('unique_title', `Another page has the same title (${sameTitle[0]}). Give the records different names.`);
      const sameH1 = others(h1s, model.h1.toLowerCase(), page.path);
      if (sameH1.length && !sameTitle.length) block('unique_heading', `Another page has the same main heading (${sameH1[0]}). Give the records different names.`);
      if (!filled(meta.description)) block('description', 'This page has no description for search results. Add some text to the records it is built from.');
      else {
        const same = others(descriptions, meta.description.toLowerCase(), page.path);
        if (same.length) block('unique_description', `Another page has the same search description (${same[0]}). Add text that is different for each.`);
      }
      // The structured data may only state what a visitor can see on the page.
      const schema = schemaFor(site, page, built);
      const hidden = notVisible(schema.visible, model);
      if (hidden.length) block('schema', `The page markup for search engines names "${hidden[0].slice(0, 60)}", but the page does not show it. Check the store details and prices this page uses.`);
      const banned = forbiddenKeys(schema.graph);
      if (banned.length) block('schema', `The page markup for search engines contains "${banned[0]}", which this app never adds.`);
      if (meta.title.length > LIMITS.TITLE_CHARS) warn('title_length', `The title has ${meta.title.length} characters. Search results usually show about ${LIMITS.TITLE_CHARS}; a shorter shop or device name helps.`);
      if (FAQ_TYPES.includes(page.type) && !model.faqs) warn('faq', 'Add at least one question and answer that fits this page.');
      if (page.path !== '/' && (inbound.get(page.path) || 0) < LIMITS.MIN_INBOUND) warn('inbound_links', 'Fewer than two other pages link here. Publishing the related device, brand or repair pages adds links.');
      const sim = similar.get(r);
      if (sim && sim.score >= LIMITS.SIMILAR_BLOCK) block('duplicate', `This page reads almost the same as ${sim.path} (${Math.round(sim.score * 100)}% the same once names and numbers are set aside). Add something that is true only for this page, such as a question and answer, notes or a description.`);
      else if (sim && sim.score >= LIMITS.SIMILAR_WARN) warn('similar', `This page is ${Math.round(sim.score * 100)}% the same as ${sim.path} once names and numbers are set aside. Something written for this page would help.`);
    }

    if (page.type === 'repair') {
      const f = repairFacts(page);
      if (!f.have.turnaround) block('turnaround', 'Add a turnaround time for this repair.');
      if (f.count < LIMITS.REPAIR_FACTS) {
        const missing = { price: 'a price', turnaround: 'turnaround', warranty: 'warranty', part_grade: 'part quality', description: 'a description of the repair type', symptoms: 'signs you may need it', faq: 'a question and answer' };
        block('repair_facts', `This page has ${f.count} of the ${LIMITS.REPAIR_FACTS} details a repair page needs. Add ${Object.keys(f.have).filter((k) => !f.have[k]).map((k) => missing[k]).join(', ')}.`);
      }
      if (f.offer.price_type !== 'quote') {
        const age = f.offer.confirmed_on ? daysSince(f.offer.confirmed_on, now) : Infinity;
        if (age > LIMITS.PRICE_AGE_DAYS) warn('price_age', `Check this price is still right and save the offer again: it was last confirmed ${f.offer.confirmed_on ? `${age} days ago` : 'never'}.`);
      }
    }

    if (page.type === 'area') {
      const a = get('SELECT * FROM areas WHERE id = ?', page.area_id);
      const fields = ['service_modes', 'travel_note', 'landmark_note', 'days_served', 'local_text'].filter((k) => filled(a[k])).length;
      if (fields < LIMITS.AREA_FIELDS) block('area_detail', `This area has ${fields} of the ${LIMITS.AREA_FIELDS} local details it needs. Fill in how you serve it, days, travel, a nearby landmark or your own text about it.`);
      if (words(a.local_text) < LIMITS.AREA_TEXT_WORDS) block('area_text', `Write at least ${LIMITS.AREA_TEXT_WORDS} words of your own about serving ${a.name} (now ${words(a.local_text)}).`);
      if (areaCount > LIMITS.MAX_AREAS) warn('many_areas', `You have ${areaCount} areas. Keep area pages for places you really serve.`);
    }
  }

  const results = rows.map(({ page, items }) => {
    const blocks = items.filter((i) => i.level === 'block').length;
    const warns = items.length - blocks;
    const level = blocks ? 'block' : warns ? 'warn' : 'pass';
    return { page, check: { level, score: Math.max(0, 100 - 25 * blocks - 5 * warns), items } };
  });

  tx(() => {
    for (const { page, check } of results) {
      // Pages that are not live follow their check: blocked or ready. Live and taken down pages keep their status;
      // a live page that now fails is served as noindex by the renderer until it is fixed.
      const status = ['draft', 'blocked', 'ready'].includes(page.status) ? (check.level === 'block' ? 'blocked' : 'ready') : page.status;
      run('UPDATE pages SET status = ?, check_level = ?, check_json = ?, checked_at = CURRENT_TIMESTAMP WHERE id = ?', status, check.level, JSON.stringify(check), page.id);
    }
    kvSet(STALE_KEY, '0');
  });
  return { checked: results.length, by_level: results.reduce((m, r) => ({ ...m, [r.check.level]: (m[r.check.level] || 0) + 1 }), {}) };
}

// Results are stale after any change to shop data or settings (db.clearRenderCache marks them).
const isStale = () => kvGet(STALE_KEY) !== '0' || !!get('SELECT 1 AS x FROM pages WHERE checked_at IS NULL LIMIT 1');
function ensureChecks() { if (isStale()) checkAll(); }


// ---- publishing. Only pages that pass the check (pass or warn) can be published for search engines;
// a blocked page can go live only as noindex, by the shop's own choice.
function publishPage(id, { noindex = false } = {}, actor = '') {
  ensureChecks();
  const page = get('SELECT * FROM pages WHERE id = ?', Number(id));
  if (!page) throw new AppError(`No page with id ${id}`, 404);
  const check = JSON.parse(page.check_json || '{"items":[]}');
  if (page.check_level === 'block' && !noindex) {
    const todo = check.items.filter((i) => i.level === 'block').map((i) => i.message);
    throw new AppError(`This page is not ready for search engines. Fix first: ${todo.join(' ')} Or publish it as noindex.`, 409);
  }
  tx(() => {
    run(`UPDATE pages SET status = 'published', noindex = ?, published_at = CURRENT_TIMESTAMP,
         first_published_at = COALESCE(first_published_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = ?`, noindex ? 1 : 0, page.id);
    clearRenderCache(); // links on other pages change once this page is live
  });
  audit(actor, 'page.publish', `${page.path}${noindex ? ' (noindex)' : ''}`);
  return get('SELECT id, path, status, noindex FROM pages WHERE id = ?', page.id);
}

function unpublishPage(id, actor = '') {
  const page = get('SELECT * FROM pages WHERE id = ?', Number(id));
  if (!page) throw new AppError(`No page with id ${id}`, 404);
  tx(() => {
    run("UPDATE pages SET status = 'unpublished', updated_at = CURRENT_TIMESTAMP WHERE id = ?", page.id);
    clearRenderCache();
  });
  audit(actor, 'page.unpublish', page.path);
  return get('SELECT id, path, status, noindex FROM pages WHERE id = ?', page.id);
}

// Publishes every page that is ready (passed the check and not live yet). Blocked pages are left alone.
function publishReady(actor = '') {
  ensureChecks();
  const ready = all("SELECT id, path FROM pages WHERE status = 'ready' ORDER BY id");
  if (!ready.length) return { published: 0, paths: [] };
  tx(() => {
    for (const p of ready) {
      run(`UPDATE pages SET status = 'published', noindex = 0, published_at = CURRENT_TIMESTAMP,
           first_published_at = COALESCE(first_published_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = ?`, p.id);
    }
    clearRenderCache();
  });
  audit(actor, 'page.publish_ready', `${ready.length} pages`);
  return { published: ready.length, paths: ready.map((p) => p.path) };
}

module.exports = { LIMITS, COMPARED, checkAll, ensureChecks, isStale, mainText, nameMasker, shingles, mostSimilar, publishPage, unpublishPage, publishReady };
