// sitemap.xml and robots.txt for the public site, built from the shop's own page list.
//
// The sitemap lists only pages that are live and meant for search engines: published, not noindex and
// not blocked by the quality check. lastmod is left out for now: shop data edits change a page without a
// reliable change date, and Google ignores lastmod values that are not accurate.
const { all } = require('./db');

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function sitemapPaths() {
  require('./quality').ensureChecks(); // loaded here: quality.js builds on the renderer
  return all(`SELECT path FROM pages WHERE status = 'published' AND noindex = 0 AND IFNULL(check_level, 'pass') <> 'block'
              ORDER BY path = '/' DESC, path`).map((r) => r.path);
}

function sitemapXml(origin) {
  const urls = sitemapPaths().map((p) => `  <url><loc>${xmlEsc(new URL(p, origin).href)}</loc></url>`);
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', ''].join('\n');
}

// The admin and API are kept out of search results; everything else may be crawled.
function robotsTxt(origin) {
  return ['User-agent: *', 'Disallow: /admin/', 'Disallow: /api/', '', `Sitemap: ${new URL('/sitemap.xml', origin).href}`, ''].join('\n');
}

module.exports = { sitemapXml, robotsTxt, sitemapPaths };
