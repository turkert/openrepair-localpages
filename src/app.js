// The whole app as one fetch-style handler: (Request) -> Response.
// server.js (Node.js) and worker.mjs (Cloudflare) are thin wrappers around this.
const { verifyPage } = require('./verify-page');
const { health } = require('./health');
const { notSetUpPage } = require('./layout');
const { handleApi } = require('./api');
const { resolvePath } = require('./planner');
const { renderPublished } = require('./render');
const { sitemapXml, robotsTxt } = require('./sitemap');
const db = require('./db');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  // Only our own scripts may run. Public pages need no script at all.
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",
};

// Startup check: render pages and verify them once, on the first request. (Cloudflare does not allow
// random values outside a request, and the renderer uses one per page.)
let started = false;
function startupCheck() {
  started = true;
  const h = health();
  if (h.ok) return;
  const problems = [...h.checks.parts_supplier.problems, ...Object.entries(h.checks.themes.themes).flatMap(([n, t]) => (t.problems || []).map((p) => `${n}: ${p}`)), h.checks.database.problem].filter(Boolean);
  console.error('Startup check failed:', problems.join(' '));
}

const json = (body, status = 200) => Response.json(body, { status });

function publicPage(html, status = 200) {
  const v = verifyPage(html);
  // A page that fails the verifier is never served as is. The built-in layout is used instead.
  const out = v.ok ? html : notSetUpPage();
  return new Response(out, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

// serveAsset(pathname) returns a Response for a file in public/. ip is the client address, used for login throttling.
async function handle(request, serveAsset, ip = '') {
  if (!started) startupCheck();
  const url = new URL(request.url);
  const path = url.pathname;

  let res; let moved; let page;
  if (path === '/health') {
    const h = health();
    res = json(h, h.ok ? 200 : 500);
  } else if (path.startsWith('/api/')) res = await handleApi(request, path.slice(4), ip);
  else if (path === '/admin') res = Response.redirect(new URL('/admin/', url), 301);
  else if (path.startsWith('/admin/')) res = await serveAsset(path.endsWith('/') ? `${path}index.html` : path);
  else if (path === '/robots.txt') res = new Response(robotsTxt(url.origin), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  else if (path === '/sitemap.xml' && db.hasDriver()) res = new Response(sitemapXml(url.origin), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
  else if ((request.method === 'GET' || request.method === 'HEAD') && db.hasDriver() && (page = renderPublished(path, url.origin))) {
    // The renderer has already run the output verifier; it runs again here as the last gate before serving.
    res = publicPage(page.html);
  }
  else if (path === '/') res = publicPage(notSetUpPage());
  else if ((request.method === 'GET' || request.method === 'HEAD') && (moved = db.hasDriver() && resolvePath(path)?.redirect)) {
    // Old paths of renamed pages keep working. Only own paths are stored, so this never sends visitors away.
    res = new Response(null, { status: 301, headers: { Location: moved } });
  }
  else res = new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  if (path.startsWith('/api/') || path === '/health') out.headers.set('Cache-Control', 'no-store');
  return out;
}

module.exports = { handle };
