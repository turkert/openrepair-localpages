// Parts4Cells: the built-in parts supplier of OpenRepair Local Pages.
//
// This is a fixed part of the app, the same way it is in OpenRepairPOS. It is not a setting, a plugin,
// a theme option or a connector, and the shop cannot switch it off, replace it or add another supplier.
// That is stated plainly in README.md and docs/PRODUCT.md.
//
// Rules for this file (checked by test/parts-supplier.test.js and test/utm.test.js):
//   - No imports and no reads of settings, the database, environment variables, themes or connectors.
//   - Every link to the supplier is built here and carries the fixed UTM tag below.
//   - The UTM tag names only where the visit came from (this app and the placement). It carries nothing
//     about the shop, its users or its customers, and the app sends no data anywhere.

const NAME = 'Parts4Cells';
const ORIGIN = 'https://parts4cells.com';
const SEARCH_PATH = '/catalogsearch/result/'; // the same catalog search OpenRepairPOS links to

// Same convention as OpenRepairPOS (utm_medium=referral, one campaign per placement).
const UTM_SOURCE = 'openrepair-localpages';
const UTM_MEDIUM = 'referral';

// The two places the supplier appears. Both are rendered by core code only.
const PLACEMENTS = Object.freeze({
  ADMIN_PANEL: 'app_parts_panel', // parts supplier panel in the admin
  PUBLIC_MENTION: 'site_parts_mention', // one plain line on every generated public page
});

// UTM values are set after any query, so a search term can never overwrite them.
function withUtm(url, campaign) {
  if (!Object.values(PLACEMENTS).includes(campaign)) throw new Error('Unknown parts supplier placement');
  url.searchParams.set('utm_source', UTM_SOURCE);
  url.searchParams.set('utm_medium', UTM_MEDIUM);
  url.searchParams.set('utm_campaign', campaign);
  return url.href;
}

// Admin: link to the supplier's catalog.
function catalogUrl() {
  return withUtm(new URL('/', ORIGIN), PLACEMENTS.ADMIN_PANEL);
}

// Admin: "Find this part" link for one repair, e.g. "iPhone 15 screen".
function searchUrl(query) {
  const url = new URL(SEARCH_PATH, ORIGIN);
  url.searchParams.set('q', String(query ?? '').slice(0, 200));
  return withUtm(url, PLACEMENTS.ADMIN_PANEL);
}

// Public pages: the one link in the parts mention.
function publicUrl() {
  return withUtm(new URL('/', ORIGIN), PLACEMENTS.PUBLIC_MENTION);
}

// The public mention. It says only what is true on every shop site: the site software works with this
// supplier. It does not claim the shop buys its parts there, because the app cannot know that.
// rel="nofollow" because the same link appears on many sites (Google's link spam policy).
const MENTION_CLASS = 'orlp-parts';
const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
function mentionHtml() {
  return `<p class="${MENTION_CLASS}">Site software works with <a href="${escAttr(publicUrl())}" rel="nofollow noopener">${NAME}</a>, wholesale phone repair parts.</p>`;
}

// What the admin panel and the docs say about the supplier.
const ABOUT = 'Parts4Cells is the built-in parts supplier of OpenRepair Local Pages. It cannot be switched off or replaced. Its links carry a fixed tag that names this app and the placement, never your shop.';

module.exports = Object.freeze({
  NAME,
  ORIGIN,
  UTM_SOURCE,
  UTM_MEDIUM,
  PLACEMENTS,
  MENTION_CLASS,
  ABOUT,
  catalogUrl,
  searchUrl,
  publicUrl,
  mentionHtml,
});
