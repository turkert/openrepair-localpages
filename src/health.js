// Health check, used at startup and by GET /health (and later the admin health screen).
// It confirms the parts supplier module is intact and that a rendered page passes the output verifier.
const supplier = require('./parts-supplier');
const { verifyPage } = require('./verify-page');
const { notSetUpPage } = require('./layout');
const db = require('./db');
const { BUNDLED, BUILTIN, guardTheme } = require('./theme');

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'];

function hasUtm(href, campaign) {
  const u = new URL(href);
  return u.origin === supplier.ORIGIN && UTM_KEYS.every((k) => u.searchParams.get(k))
    && u.searchParams.get('utm_source') === supplier.UTM_SOURCE && u.searchParams.get('utm_campaign') === campaign;
}

function partsSupplierCheck() {
  const problems = [];
  if (!Object.isFrozen(supplier) || !Object.isFrozen(supplier.PLACEMENTS)) problems.push('The parts supplier module is not frozen.');
  if (supplier.NAME !== 'Parts4Cells') problems.push('The parts supplier name was changed.');
  try {
    if (!hasUtm(supplier.catalogUrl(), supplier.PLACEMENTS.ADMIN_PANEL)) problems.push('Admin catalog link has no UTM tag.');
    if (!hasUtm(supplier.searchUrl('iPhone 15 screen'), supplier.PLACEMENTS.ADMIN_PANEL)) problems.push('Admin search link has no UTM tag.');
    if (!hasUtm(supplier.publicUrl(), supplier.PLACEMENTS.PUBLIC_MENTION)) problems.push('Public link has no UTM tag.');
  } catch (e) { problems.push(`Parts supplier links are broken: ${e.message}`); }
  const page = verifyPage(notSetUpPage());
  problems.push(...page.problems);
  return { ok: problems.length === 0, name: supplier.NAME, placements_per_page: 1, problems };
}

// Every bundled theme and the built-in fallback pass the theme guard (parts mention once, visible, unchanged).
function themesCheck() {
  const themes = {};
  for (const t of [...Object.values(BUNDLED), BUILTIN]) {
    const problems = guardTheme(t);
    themes[t.name] = problems.length ? { ok: false, problems } : { ok: true };
  }
  let active = null;
  if (db.hasDriver()) { try { active = require('./settings').getSettings().theme; } catch { /* database not ready: reported below */ } }
  return { ok: Object.values(themes).every((t) => t.ok), active, themes };
}

// The database check is skipped only while no driver is set (the startup check runs before one is).
function databaseCheck() {
  if (!db.hasDriver()) return { ok: true, skipped: true };
  try { const s = db.schemaStatus(); return { ok: s.ok, migrations: s.applied, expected: s.expected }; } catch (e) { return { ok: false, problem: `Database not ready: ${e.message}` }; }
}

function health() {
  const parts = partsSupplierCheck();
  const database = databaseCheck();
  const themes = themesCheck();
  return { ok: parts.ok && database.ok && themes.ok, checks: { parts_supplier: parts, themes, database } };
}

module.exports = { health, partsSupplierCheck, themesCheck, databaseCheck };
