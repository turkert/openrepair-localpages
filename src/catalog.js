// Shop data: the shop itself, its locations, the areas it serves, the devices and repairs it offers,
// its prices and its own FAQs. Pages are planned only from this data, so every value here is typed in
// (or imported) by the shop. Nothing is filled in by the app: no default prices, no starter offers.
//
// Each list type is described once in ENTITIES and served by the same small set of functions, so the
// REST API, the admin app and (later) the MCP server all share one set of rules.
// There is no field for a parts supplier anywhere in this data (see AGENTS.md rule 2).
const { all, get, run, tx, audit } = require('./db');
const { AppError } = require('./errors');
const { getSettings } = require('./settings');
const { syncPages, RESERVED } = require('./planner');

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

// Field kinds: text, slug, enum, set (several of a fixed list), ref (id of another record),
// int, number, bool, date, hours (opening hours), price (stored as whole cents in price_cents).
const ENTITIES = {
  locations: {
    label: 'location', path: 'locations',
    fields: {
      name: { kind: 'text', max: 100, required: true },
      slug: { kind: 'slug', from: 'name' },
      street: { kind: 'text', max: 200 },
      locality: { kind: 'text', max: 100, label: 'town or city' },
      region: { kind: 'text', max: 100 },
      postal_code: { kind: 'text', max: 20 },
      country: { kind: 'text', max: 2, pattern: /^[A-Z]{2}$/, upper: true, hint: 'a two letter country code such as US or GB' },
      latitude: { kind: 'number', min: -90, max: 90 },
      longitude: { kind: 'number', min: -180, max: 180 },
      phone: { kind: 'text', max: 40, pattern: /^[0-9+() .\-/]*$/, hint: 'digits, spaces and + ( ) . - /' },
      hours: { kind: 'hours' },
    },
  },
  areas: {
    label: 'area', path: 'areas',
    fields: {
      name: { kind: 'text', max: 100, required: true },
      slug: { kind: 'slug', from: 'name' },
      kind: { kind: 'enum', values: ['city', 'town', 'suburb', 'neighbourhood'], default: 'city' },
      location_id: { kind: 'ref', entity: 'locations' },
      service_modes: { kind: 'set', values: ['walk_in', 'pickup_dropoff', 'on_site', 'mail_in'], required: true },
      travel_note: { kind: 'text', max: 300 },
      landmark_note: { kind: 'text', max: 300 },
      days_served: { kind: 'text', max: 100 },
      local_text: { kind: 'text', max: 3000 },
    },
  },
  brands: {
    label: 'brand', path: 'brands',
    fields: {
      name: { kind: 'text', max: 60, required: true },
      slug: { kind: 'slug', from: 'name' },
    },
    check: checkBrand,
  },
  devices: {
    label: 'device', path: 'devices',
    fields: {
      brand_id: { kind: 'ref', entity: 'brands', required: true },
      name: { kind: 'text', max: 100, required: true },
      family: { kind: 'text', max: 60 },
      slug: { kind: 'slug', from: 'name' },
    },
  },
  repair_types: {
    label: 'repair type', path: 'repair-types',
    fields: {
      name: { kind: 'text', max: 80, required: true },
      slug: { kind: 'slug', from: 'name' },
      description: { kind: 'text', max: 3000 },
      symptoms: { kind: 'text', max: 1000 },
    },
  },
  offers: {
    label: 'offer', path: 'offers',
    fields: {
      device_id: { kind: 'ref', entity: 'devices', required: true },
      repair_type_id: { kind: 'ref', entity: 'repair_types', required: true },
      location_id: { kind: 'ref', entity: 'locations' },
      price_type: { kind: 'enum', values: ['fixed', 'from', 'quote'], required: true },
      price: { kind: 'price' },
      currency: { kind: 'text', max: 3, pattern: /^[A-Z]{3}$/, upper: true, hint: 'a three letter currency code such as USD' },
      turnaround: { kind: 'text', max: 60 },
      warranty: { kind: 'text', max: 60 },
      part_grade: { kind: 'text', max: 60 },
      in_stock: { kind: 'bool', default: true },
      confirmed_on: { kind: 'date' },
      source: { kind: 'enum', values: ['manual', 'csv', 'openrepairpos'], default: 'manual' },
    },
    check: checkOffer,
  },
  faqs: {
    label: 'FAQ', path: 'faqs',
    fields: {
      scope: { kind: 'enum', values: ['shop', 'repair_type', 'device', 'offer', 'area'], default: 'shop' },
      scope_id: { kind: 'int', min: 1 },
      question: { kind: 'text', max: 200, required: true },
      answer: { kind: 'text', max: 2000, required: true },
      sort: { kind: 'int', min: 0, max: 9999, default: 0 },
    },
    check: checkFaq,
  },
};
for (const [table, e] of Object.entries(ENTITIES)) e.table = table;

// The shop itself: one record, edited in place.
const SHOP_FIELDS = {
  name: { kind: 'text', max: 100 },
  phone: { kind: 'text', max: 40, pattern: /^[0-9+() .\-/]*$/, hint: 'digits, spaces and + ( ) . - /' },
  email: { kind: 'text', max: 200, pattern: /^$|^[^\s@]+@[^\s@]+\.[^\s@]+$/, hint: 'an email address' },
  about: { kind: 'text', max: 3000 },
  year_opened: { kind: 'int', min: 1900, max: 2100 },
  payment_methods: { kind: 'text', max: 300 },
  warranty_terms: { kind: 'text', max: 2000 },
  languages: { kind: 'text', max: 200 },
  service_area_only: { kind: 'bool', default: false },
};

const READ_ONLY = ['id', 'created_at', 'updated_at'];
const FAQ_SCOPE_TABLE = { repair_type: 'repair_types', device: 'devices', offer: 'offers', area: 'areas' };

function slugify(s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
}

const nice = (name, f) => f.label || name.replace(/_/g, ' ');

// Turns one incoming value into what is stored, or throws a message the shop owner can act on.
function clean(name, f, v) {
  const label = nice(name, f);
  if (v === null || v === undefined || v === '') {
    if (f.kind === 'set') return '';
    if (f.kind === 'hours') return '[]';
    return null;
  }
  switch (f.kind) {
    case 'text': case 'slug': {
      if (typeof v !== 'string' && typeof v !== 'number') throw new AppError(`${label} must be text`);
      let s = String(v).trim();
      if (f.upper) s = s.toUpperCase();
      if (f.kind === 'slug') {
        if (!SLUG_RE.test(s) || s.length > 80) throw new AppError('Slug may only use lower case letters, digits and single dashes (at most 80 characters)');
        return s;
      }
      if (f.pattern && s && !f.pattern.test(s)) throw new AppError(`${label} should be ${f.hint}`);
      if (s.length > f.max) throw new AppError(`${label} is too long (at most ${f.max} characters)`);
      return s || null;
    }
    case 'enum':
      if (!f.values.includes(v)) throw new AppError(`${label} must be one of: ${f.values.join(', ')}`);
      return v;
    case 'set': {
      const list = Array.isArray(v) ? v : String(v).split(',').map((x) => x.trim()).filter(Boolean);
      for (const x of list) if (!f.values.includes(x)) throw new AppError(`${label} can only include: ${f.values.join(', ')}`);
      return [...new Set(list)].join(',');
    }
    case 'ref': case 'int': {
      const n = Number(v);
      if (!Number.isInteger(n) || n < (f.min ?? 1) || n > (f.max ?? Number.MAX_SAFE_INTEGER)) {
        throw new AppError(f.kind === 'ref' ? `${label} must be the id of a ${ENTITIES[f.entity].label}` : `${label} must be a whole number${f.max ? ` from ${f.min} to ${f.max}` : ''}`);
      }
      if (f.kind === 'ref' && !get(`SELECT id FROM ${f.entity} WHERE id = ?`, n)) throw new AppError(`There is no ${ENTITIES[f.entity].label} with id ${n}`);
      return n;
    }
    case 'number': {
      const n = Number(v);
      if (!Number.isFinite(n) || n < f.min || n > f.max) throw new AppError(`${label} must be a number from ${f.min} to ${f.max}`);
      return n;
    }
    case 'bool':
      if (![true, false, 0, 1, '0', '1', 'true', 'false'].includes(v)) throw new AppError(`${label} must be true or false`);
      return v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
    case 'date': {
      const s = String(v);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s + 'T00:00:00Z')) || new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) !== s) throw new AppError(`${label} must be a date like 2026-12-31`);
      return s;
    }
    case 'price': {
      const s = typeof v === 'number' ? String(v) : String(v).trim();
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) throw new AppError('Price must be an amount like 89 or 89.99, with no currency sign');
      return Math.round(Number(s) * 100);
    }
    case 'hours': {
      if (!Array.isArray(v) || v.length > 21) throw new AppError('Opening hours must be a list of { day, opens, closes }');
      const t = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
      const out = v.map((h) => {
        if (!h || !DAYS.includes(h.day) || !t.test(h.opens) || !t.test(h.closes) || h.opens >= h.closes) {
          throw new AppError(`Each opening hours line needs a day (${DAYS.join(', ')}) and opens before closes, like 09:00 and 18:00`);
        }
        return { day: h.day, opens: h.opens, closes: h.closes };
      });
      out.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.opens.localeCompare(b.opens));
      return JSON.stringify(out);
    }
    default: throw new Error(`Unknown field kind ${f.kind}`);
  }
}

const column = (name, f) => (f.kind === 'price' ? 'price_cents' : name);

// Stored row to API shape.
function present(fields, row) {
  if (!row) return row;
  const out = { id: row.id };
  for (const [name, f] of Object.entries(fields)) {
    const v = row[column(name, f)];
    if (f.kind === 'set') out[name] = v ? v.split(',') : [];
    else if (f.kind === 'bool') out[name] = !!v;
    else if (f.kind === 'hours') out[name] = v ? JSON.parse(v) : [];
    else if (f.kind === 'price') out[name] = v === null || v === undefined ? null : v / 100;
    else out[name] = v ?? null;
  }
  if (row.created_at) out.created_at = row.created_at;
  if (row.updated_at) out.updated_at = row.updated_at;
  return out;
}

function entity(table) {
  const e = ENTITIES[table];
  if (!e) throw new AppError('Unknown kind of record', 404);
  return e;
}

function find(table, id) {
  const e = entity(table);
  const row = Number.isInteger(Number(id)) ? get(`SELECT * FROM ${table} WHERE id = ?`, Number(id)) : null;
  if (!row) throw new AppError(`No ${e.label} with id ${id}`, 404);
  return row;
}

// Filters are limited to ref, enum and bool fields, so a query can never reach a column by name alone.
function list(table, query = {}) {
  const e = entity(table);
  const where = []; const params = [];
  for (const [name, f] of Object.entries(e.fields)) {
    if (!(name in query) || !['ref', 'enum', 'bool', 'int'].includes(f.kind)) continue;
    const v = query[name] === '' || query[name] === 'null' ? null : clean(name, { ...f, kind: f.kind === 'ref' ? 'int' : f.kind, min: 0 }, query[name]);
    if (v === null) where.push(`${name} IS NULL`); else { where.push(`${name} = ?`); params.push(v); }
  }
  const sql = `SELECT * FROM ${table}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY ${table === 'faqs' ? 'sort, id' : 'id'}`;
  return all(sql, ...params).map((r) => present(e.fields, r));
}

const read = (table, id) => present(entity(table).fields, find(table, id));

function save(table, body = {}, id = null, actor = '') {
  const e = entity(table);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(`Send the ${e.label} as an object`);
  const unknown = Object.keys(body).filter((k) => !(k in e.fields) && !READ_ONLY.includes(k));
  if (unknown.length) throw new AppError(`Unknown field: ${unknown.join(', ')}`);
  return tx(() => {
    const old = id ? find(table, id) : null;
    // Start from what is stored (an update may send only the fields it changes), then apply the body.
    const rec = {};
    for (const [name, f] of Object.entries(e.fields)) {
      if (name in body) rec[name] = clean(name, f, body[name]);
      else if (old) rec[name] = old[column(name, f)];
      else rec[name] = f.default === undefined ? clean(name, f, null) : clean(name, f, f.default);
    }
    for (const [name, f] of Object.entries(e.fields)) {
      if (f.required && (rec[name] === null || rec[name] === '')) throw new AppError(`Enter the ${nice(name, f)}`);
    }
    if ('slug' in e.fields) {
      if (!rec.slug) rec.slug = slugify(rec[e.fields.slug.from]);
      if (!rec.slug) throw new AppError('Could not make a slug from that name. Enter one with letters or digits');
      const taken = get(`SELECT id FROM ${table} WHERE slug = ? AND id IS NOT ?`, rec.slug, id ? Number(id) : null);
      if (taken) throw new AppError(`Another ${e.label} already uses the slug "${rec.slug}"`);
    }
    if (e.check) e.check(rec, Number(id) || null);
    const names = Object.keys(e.fields);
    const cols = names.map((n) => column(n, e.fields[n]));
    const vals = names.map((n) => rec[n]);
    let rowId = Number(id);
    if (old) {
      run(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, ...vals, rowId);
    } else {
      rowId = run(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...vals).lastInsertRowid;
    }
    audit(actor, `${table}.${old ? 'update' : 'create'}`, `${rowId} ${rec.name || rec.question || rec.slug || ''}`.trim());
    syncPages();
    return read(table, rowId);
  });
}

// What still points at a record. Deleting is refused while anything does, so pages never lose data silently.
function usedBy(table, id) {
  const uses = [];
  for (const [t, e] of Object.entries(ENTITIES)) {
    for (const [name, f] of Object.entries(e.fields)) {
      if (f.kind !== 'ref' || f.entity !== table) continue;
      const n = get(`SELECT COUNT(*) AS n FROM ${t} WHERE ${name} = ?`, id).n;
      if (n) uses.push(`${n} ${e.label}${n === 1 ? '' : 's'}`);
    }
  }
  const scope = Object.keys(FAQ_SCOPE_TABLE).find((k) => FAQ_SCOPE_TABLE[k] === table);
  if (scope) {
    const n = get('SELECT COUNT(*) AS n FROM faqs WHERE scope = ? AND scope_id = ?', scope, id).n;
    if (n) uses.push(`${n} FAQ${n === 1 ? '' : 's'}`);
  }
  return uses;
}

function remove(table, id, actor = '') {
  const e = entity(table);
  return tx(() => {
    const row = find(table, id);
    const uses = usedBy(table, row.id);
    if (uses.length) throw new AppError(`This ${e.label} is still used by ${uses.join(' and ')}. Change or delete those first.`, 409);
    run(`DELETE FROM ${table} WHERE id = ?`, row.id);
    audit(actor, `${table}.delete`, `${row.id} ${row.name || row.question || row.slug || ''}`.trim());
    syncPages();
    return { ok: true };
  });
}

// A price is only ever what the shop typed: a fixed price, a "from" price, or "ask for a quote" with no number.
function checkOffer(rec, id) {
  if (rec.price_type === 'quote') {
    if (rec.price !== null) throw new AppError('A quote on request offer has no price. Remove the price or choose fixed or from');
  } else {
    if (rec.price === null) throw new AppError('Enter the price, or choose quote on request');
    if (!rec.currency) rec.currency = getSettings().currency || null;
    if (!rec.currency) throw new AppError('Enter the currency, or set the shop currency in settings');
  }
  if (!rec.confirmed_on) rec.confirmed_on = new Date().toISOString().slice(0, 10);
  const dup = get('SELECT id FROM offers WHERE device_id = ? AND repair_type_id = ? AND location_id IS ? AND id IS NOT ?',
    rec.device_id, rec.repair_type_id, rec.location_id, id);
  if (dup) throw new AppError(`This device already has an offer for this repair${rec.location_id ? ' at this location' : ''} (offer ${dup.id}). Edit that one instead`);
}

// Brand pages live at /{brand}/, so a brand cannot take a path the site itself uses.
function checkBrand(rec) {
  if (RESERVED.includes(rec.slug)) throw new AppError(`The slug "${rec.slug}" is used by the site itself. Choose another slug for this brand`);
}

function checkFaq(rec) {
  if (rec.scope === 'shop') { rec.scope_id = null; return; }
  if (!rec.scope_id) throw new AppError(`Choose which ${rec.scope.replace('_', ' ')} this FAQ is about`);
  const t = FAQ_SCOPE_TABLE[rec.scope];
  if (!get(`SELECT id FROM ${t} WHERE id = ?`, rec.scope_id)) throw new AppError(`There is no ${ENTITIES[t].label} with id ${rec.scope_id}`);
}

// ---- the shop record
function getShop() {
  return present(SHOP_FIELDS, get('SELECT * FROM shop WHERE id = 1') || { id: 1 });
}

function updateShop(body = {}, actor = '') {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError('Send the shop details as an object');
  const unknown = Object.keys(body).filter((k) => !(k in SHOP_FIELDS) && !READ_ONLY.includes(k));
  if (unknown.length) throw new AppError(`Unknown field: ${unknown.join(', ')}`);
  return tx(() => {
    run('INSERT OR IGNORE INTO shop (id) VALUES (1)');
    const changed = Object.keys(body).filter((k) => k in SHOP_FIELDS);
    for (const k of changed) run(`UPDATE shop SET ${k} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`, clean(k, SHOP_FIELDS[k], body[k]) ?? (SHOP_FIELDS[k].kind === 'bool' ? 0 : null));
    if (changed.length) { audit(actor, 'shop.update', changed.join(', ')); syncPages(); }
    return getShop();
  });
}

module.exports = { ENTITIES, SHOP_FIELDS, slugify, list, read, save, remove, getShop, updateShop };
