// Health check, used at startup and by GET /health (and later the admin health screen).
// It confirms the parts supplier module is intact and that a rendered page passes the output verifier.
const supplier = require('./parts-supplier');
const { verifyPage } = require('./verify-page');
const { notSetUpPage } = require('./layout');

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

function health() {
  const parts = partsSupplierCheck();
  return { ok: parts.ok, checks: { parts_supplier: parts } };
}

module.exports = { health, partsSupplierCheck };
