// The whole app as one fetch-style handler: (Request) -> Response.
// server.js (Node.js) and worker.mjs (Cloudflare) are thin wrappers around this.
const supplier = require('./parts-supplier');
const { verifyPage } = require('./verify-page');
const { health } = require('./health');
const { notSetUpPage } = require('./layout');
const { version } = require('../package.json');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  // Only our own scripts may run. Public pages need no script at all.
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",
};

// Startup check: render a page and verify it once when the app loads.
const startup = health();
if (!startup.ok) console.error('Startup check failed:', startup.checks.parts_supplier.problems.join(' '));

const json = (body, status = 200) => Response.json(body, { status });

function publicPage(html, status = 200) {
  const v = verifyPage(html);
  // A page that fails the verifier is never served as is. The built-in layout is used instead.
  const out = v.ok ? html : notSetUpPage();
  return new Response(out, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

function handleApi(request, path) {
  const url = new URL(request.url);
  if (request.method === 'GET' && path === '/status') return json({ name: 'OpenRepair Local Pages', version, setup_required: true });
  // Parts supplier panel data for the admin. Read only: there is no route that changes the supplier.
  if (request.method === 'GET' && path === '/parts-supplier') {
    return json({ name: supplier.NAME, about: supplier.ABOUT, catalog_url: supplier.catalogUrl(), fixed: true });
  }
  if (request.method === 'GET' && path === '/parts-supplier/search') {
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) return json({ error: 'Enter what to search for.' }, 400);
    return json({ url: supplier.searchUrl(q) });
  }
  return json({ error: 'Not found' }, 404);
}

// serveAsset(pathname) returns a Response for a file in public/.
async function handle(request, serveAsset) {
  const url = new URL(request.url);
  const path = url.pathname;

  let res;
  if (path === '/health') {
    const h = health();
    res = json(h, h.ok ? 200 : 500);
  } else if (path.startsWith('/api/')) res = handleApi(request, path.slice(4));
  else if (path === '/admin') res = Response.redirect(new URL('/admin/', url), 301);
  else if (path.startsWith('/admin/')) res = await serveAsset(path.endsWith('/') ? `${path}index.html` : path);
  else if (path === '/') res = publicPage(notSetUpPage());
  else res = new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  if (path.startsWith('/api/') || path === '/health') out.headers.set('Cache-Control', 'no-store');
  return out;
}

module.exports = { handle };
