// Page planner: works out which pages the shop's own data supports and keeps the pages table in step.
//
// The page count follows the offers and areas the shop entered, never a keyword or city list, so
// the site cannot grow into doorway pages (AGENTS.md rule 4). Repair by area pages are not planned
// at all: they need shop data that really differs per area, which does not exist yet.
//
// Each page is keyed by the records it is built from (for example repair:12:3:0 for device 12,
// repair type 3, no location). When a slug changes the key stays, the path moves and the old path
// gets a 301 redirect, so links and search results keep working.
const { all, get, run, tx, clearRenderCache } = require('./db');

// First path segments the site itself uses. A brand slug may not take one, or its page would hide them.
const RESERVED = Object.freeze(['about', 'admin', 'api', 'areas', 'assets', 'contact', 'health', 'locations',
  'prices', 'quote', 'repairs', 'robots.txt', 'sitemap.xml', 'static', 'warranty']);

const TYPES = Object.freeze(['home', 'prices', 'brand', 'device', 'repair', 'repair_type', 'area', 'location', 'contact', 'about', 'warranty']);
const REF_COLUMNS = ['brand_id', 'device_id', 'repair_type_id', 'offer_id', 'area_id', 'location_id'];

// The full list of pages the data supports right now, plus anything that stops a page from being planned.
function desiredPages() {
  const pages = [];
  const conflicts = [];
  const taken = new Map(); // path -> key of the page that has it
  const add = (p) => {
    const owner = taken.get(p.path);
    if (owner) { conflicts.push({ key: p.key, path: p.path, problem: `Two pages would use ${p.path}. Give one of the records a different slug.` }); return; }
    taken.set(p.path, p.key);
    pages.push(p);
  };

  const shop = get('SELECT about, warranty_terms FROM shop WHERE id = 1') || {};
  const locations = all('SELECT id, slug FROM locations ORDER BY id');
  const several = locations.length > 1;
  // Shop wide offers first, so when a shop with one store has a shop wide and a store offer for the
  // same repair, the shop wide one gets the page and the clash is reported instead of guessed away.
  const offers = all(`
    SELECT o.id, o.location_id, d.id AS device_id, d.slug AS device_slug, b.id AS brand_id, b.slug AS brand_slug,
           r.id AS repair_type_id, r.slug AS repair_slug, l.slug AS location_slug
    FROM offers o JOIN devices d ON d.id = o.device_id JOIN brands b ON b.id = d.brand_id
    JOIN repair_types r ON r.id = o.repair_type_id LEFT JOIN locations l ON l.id = o.location_id
    ORDER BY o.location_id IS NOT NULL, o.id`);

  add({ key: 'home', type: 'home', path: '/' });
  if (offers.length) add({ key: 'prices', type: 'prices', path: '/prices/' });

  const blockedBrands = new Set();
  const seen = new Set();
  for (const o of [...offers].sort((a, b) => a.brand_id - b.brand_id || a.device_id - b.device_id)) {
    if (!seen.has(`b${o.brand_id}`)) {
      seen.add(`b${o.brand_id}`);
      if (RESERVED.includes(o.brand_slug)) {
        blockedBrands.add(o.brand_id);
        conflicts.push({ key: `brand:${o.brand_id}`, path: `/${o.brand_slug}/`, problem: `The brand slug "${o.brand_slug}" is used by the site itself. Change the brand's slug.` });
      } else add({ key: `brand:${o.brand_id}`, type: 'brand', path: `/${o.brand_slug}/`, brand_id: o.brand_id });
    }
    if (blockedBrands.has(o.brand_id) || seen.has(`d${o.device_id}`)) continue;
    seen.add(`d${o.device_id}`);
    add({ key: `device:${o.device_id}`, type: 'device', path: `/${o.brand_slug}/${o.device_slug}/`, brand_id: o.brand_id, device_id: o.device_id });
  }

  for (const o of offers) {
    if (blockedBrands.has(o.brand_id)) continue;
    // Only shops with several stores get store level repair pages, and only where a store has its own offer.
    const prefix = several && o.location_id ? `/locations/${o.location_slug}` : '';
    add({
      key: `repair:${o.device_id}:${o.repair_type_id}:${o.location_id || 0}`, type: 'repair',
      path: `${prefix}/${o.brand_slug}/${o.device_slug}/${o.repair_slug}/`,
      brand_id: o.brand_id, device_id: o.device_id, repair_type_id: o.repair_type_id, offer_id: o.id, location_id: o.location_id,
    });
  }

  const types = new Map(offers.map((o) => [o.repair_type_id, o.repair_slug]));
  for (const [id, slug] of [...types].sort((a, b) => a[0] - b[0])) add({ key: `repair_type:${id}`, type: 'repair_type', path: `/repairs/${slug}/`, repair_type_id: id });

  for (const a of all('SELECT id, slug FROM areas ORDER BY id')) add({ key: `area:${a.id}`, type: 'area', path: `/areas/${a.slug}/`, area_id: a.id });
  if (several) for (const l of locations) add({ key: `location:${l.id}`, type: 'location', path: `/locations/${l.slug}/`, location_id: l.id });

  add({ key: 'contact', type: 'contact', path: '/contact/' });
  if (shop.about) add({ key: 'about', type: 'about', path: '/about/' });
  if (shop.warranty_terms) add({ key: 'warranty', type: 'warranty', path: '/warranty/' });

  return { pages, conflicts };
}

function addRedirect(from, to) {
  if (from === to) return;
  // Point older redirects straight at the new path, so a visitor never follows a chain.
  // The new path is a live page now, so it must not redirect anywhere itself.
  run('DELETE FROM redirects WHERE from_path = ?', to);
  run('UPDATE redirects SET to_path = ? WHERE to_path = ?', to, from);
  run(`INSERT INTO redirects (from_path, to_path) VALUES (?, ?)
       ON CONFLICT(from_path) DO UPDATE SET to_path = excluded.to_path, created_at = CURRENT_TIMESTAMP`, from, to);
}

const refsOf = (p) => REF_COLUMNS.map((c) => p[c] ?? null);

// Brings the pages table in line with the shop data. Runs after every change to shop data.
function syncPages() {
  return tx(() => {
    const { pages, conflicts } = desiredPages();
    const have = new Map(all('SELECT * FROM pages').map((r) => [r.key, r]));
    const want = new Set(pages.map((p) => p.key));
    const result = { added: 0, moved: 0, removed: 0, total: pages.length, conflicts };

    for (const [key, row] of have) {
      if (want.has(key)) continue;
      run('DELETE FROM pages WHERE id = ?', row.id);
      result.removed++;
    }
    // Two pages can swap paths (two devices trading slugs), so park the moving ones first.
    const moving = pages.filter((p) => have.has(p.key) && have.get(p.key).path !== p.path);
    for (const p of moving) run('UPDATE pages SET path = ? WHERE key = ?', `moving:${p.key}`, p.key);
    for (const p of pages) {
      const old = have.get(p.key);
      if (!old) {
        run(`INSERT INTO pages (key, type, path, ${REF_COLUMNS.join(', ')}) VALUES (?, ?, ?, ${REF_COLUMNS.map(() => '?').join(', ')})`, p.key, p.type, p.path, ...refsOf(p));
        result.added++;
      } else if (old.path !== p.path || refsOf(old).join() !== refsOf(p).join()) {
        run(`UPDATE pages SET path = ?, ${REF_COLUMNS.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, p.path, ...refsOf(p), old.id);
        if (old.path !== p.path) { addRedirect(old.path, p.path); result.moved++; }
      }
    }
    // A path that belongs to a page again is served, not redirected; a redirect to nowhere is dropped.
    run('DELETE FROM redirects WHERE from_path IN (SELECT path FROM pages)');
    run('DELETE FROM redirects WHERE to_path NOT IN (SELECT path FROM pages)');
    clearRenderCache();
    return result;
  });
}

// A readable name for the admin page list. The public title (with the town) comes from the renderer.
const LABEL_SQL = `
  SELECT p.*, b.name AS brand_name, d.name AS device_name, r.name AS repair_name, a.name AS area_name, l.name AS location_name
  FROM pages p LEFT JOIN brands b ON b.id = p.brand_id LEFT JOIN devices d ON d.id = p.device_id
  LEFT JOIN repair_types r ON r.id = p.repair_type_id LEFT JOIN areas a ON a.id = p.area_id LEFT JOIN locations l ON l.id = p.location_id`;

function label(r) {
  switch (r.type) {
    case 'home': return 'Home';
    case 'prices': return 'Price list';
    case 'brand': return `${r.brand_name} repair`;
    case 'device': return `${r.device_name} repair`;
    case 'repair': return `${r.device_name} ${String(r.repair_name).toLowerCase()}${r.location_id && r.path.startsWith('/locations/') ? ` (${r.location_name})` : ''}`;
    case 'repair_type': return r.repair_name;
    case 'area': return `Phone repair for ${r.area_name}`;
    case 'location': return r.location_name;
    case 'contact': return 'Contact';
    case 'about': return 'About';
    case 'warranty': return 'Warranty';
    default: return r.type;
  }
}

function present(r) {
  if (!r) return r;
  const out = { id: r.id, key: r.key, type: r.type, path: r.path, label: label(r), status: r.status, noindex: !!r.noindex };
  let check = null; try { check = r.check_json ? JSON.parse(r.check_json) : null; } catch { /* rewritten on the next check */ }
  out.check = check;
  for (const c of REF_COLUMNS) out[c] = r[c] ?? null;
  return Object.assign(out, { first_published_at: r.first_published_at, published_at: r.published_at, created_at: r.created_at, updated_at: r.updated_at });
}

function listPages(query = {}) {
  const where = []; const params = [];
  if (query.type) { where.push('p.type = ?'); params.push(String(query.type)); }
  if (query.status) { where.push('p.status = ?'); params.push(String(query.status)); }
  return all(`${LABEL_SQL}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY p.path`, ...params).map(present);
}

const readPage = (id) => present(get(`${LABEL_SQL} WHERE p.id = ?`, Number(id)));

function summary() {
  const { conflicts } = desiredPages();
  const byType = Object.fromEntries(all('SELECT type, COUNT(*) AS n FROM pages GROUP BY type').map((r) => [r.type, r.n]));
  const byStatus = Object.fromEntries(all('SELECT status, COUNT(*) AS n FROM pages GROUP BY status').map((r) => [r.status, r.n]));
  const byCheck = Object.fromEntries(all('SELECT check_level, COUNT(*) AS n FROM pages WHERE check_level IS NOT NULL GROUP BY check_level').map((r) => [r.check_level, r.n]));
  return { total: get('SELECT COUNT(*) AS n FROM pages').n, by_type: byType, by_status: byStatus, by_check: byCheck, conflicts };
}

const listRedirects = () => all('SELECT from_path, to_path, created_at FROM redirects ORDER BY from_path');

// For the public side: a published page, or a redirect to one. Drafts are not served and not redirected to.
function resolvePath(path) {
  const page = get("SELECT id, path FROM pages WHERE path = ? AND status = 'published'", path);
  if (page) return { page };
  const r = get(`SELECT r.to_path FROM redirects r JOIN pages p ON p.path = r.to_path AND p.status = 'published' WHERE r.from_path = ?`, path);
  return r ? { redirect: r.to_path } : null;
}

module.exports = { RESERVED, TYPES, desiredPages, syncPages, listPages, readPage, summary, listRedirects, resolvePath };
