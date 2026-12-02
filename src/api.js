// REST API for the admin app (cookie session) and for the shop's own integrations
// (Authorization: Bearer orlp_...). Takes a standard Request and returns a standard Response.
const A = require('./auth');
const S = require('./settings');
const C = require('./catalog');
const P = require('./planner');
const R = require('./render');
const Q = require('./quality');
const supplier = require('./parts-supplier');
const { all, tx, audit } = require('./db');
const { AppError, friendlyError } = require('./errors');
const { version } = require('../package.json');

const COOKIE = 'orlp_session';
const env = (k) => (typeof process !== 'undefined' && process.env ? process.env[k] : undefined);
const routes = [];
// access: 'public' or the lowest role allowed (editor, manager, admin)
const add = (method, path, access, fn) => {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, access, fn });
};

// ---- public
add('GET', '/status', 'public', () => {
  const setup = A.needsSetup();
  return { name: 'OpenRepair Local Pages', version, setup_required: setup, setup_code_required: setup && !!env('SETUP_CODE'), site_name: S.getSettings().site_name };
});
add('POST', '/setup', 'public', (c) => tx(() => {
  if (!A.needsSetup()) throw new AppError('This site is already set up', 403);
  // Optional SETUP_CODE variable: only someone who knows it can create the first account.
  if (env('SETUP_CODE') && String(c.body.setup_code || '') !== env('SETUP_CODE')) throw new AppError('Wrong setup code', 403);
  const { name, email, password, site_name, timezone } = c.body;
  const u = A.saveUser({ name, email, password, role: 'admin' }, null, 'setup');
  const patch = {};
  if (site_name) patch.site_name = String(site_name).slice(0, 100);
  if (timezone) { try { new Intl.DateTimeFormat('en-US', { timeZone: timezone }); patch.timezone = timezone; } catch { /* keep UTC */ } }
  S.updateSettings(patch, u.name);
  audit(u.name, 'setup', 'first admin created');
  c.login(u.id);
  return u;
}));
add('POST', '/login', 'public', (c) => { const u = A.login(c.body.email, c.body.password, c.ip); c.login(u.id); return u; });

// ---- signed in
add('POST', '/logout', 'editor', (c) => { if (c.user.id) A.endSessions(c.user.id); c.logout(); return { ok: true }; });
add('GET', '/me', 'editor', (c) => c.user);
// Parts supplier panel data. Read only: no route changes, hides or replaces the supplier.
add('GET', '/parts-supplier', 'editor', () => ({ name: supplier.NAME, about: supplier.ABOUT, catalog_url: supplier.catalogUrl(), fixed: true }));
add('GET', '/parts-supplier/search', 'editor', (c) => {
  const q = String(c.query.q || '').trim();
  if (!q) throw new AppError('Enter what to search for.');
  return { url: supplier.searchUrl(q) };
});
add('GET', '/settings', 'editor', () => S.getSettings());
add('PUT', '/settings', 'manager', (c) => S.updateSettings(c.body, c.user.name));

// Shop data. Editors enter and change it; deleting needs a manager, so one slip cannot remove a page's data.
add('GET', '/shop', 'editor', () => C.getShop());
add('PUT', '/shop', 'editor', (c) => C.updateShop(c.body, c.user.name));
for (const [table, e] of Object.entries(C.ENTITIES)) {
  add('GET', `/${e.path}`, 'editor', (c) => C.list(table, c.query));
  add('POST', `/${e.path}`, 'editor', (c) => C.save(table, c.body, null, c.user.name));
  add('GET', `/${e.path}/:id`, 'editor', (c) => C.read(table, c.id));
  add('PUT', `/${e.path}/:id`, 'editor', (c) => C.save(table, c.body, c.id, c.user.name));
  add('DELETE', `/${e.path}/:id`, 'manager', (c) => C.remove(table, c.id, c.user.name));
}

// Page plan. Pages follow the shop data on their own; sync is there for a check after an import.
add('GET', '/pages/summary', 'editor', () => { Q.ensureChecks(); return P.summary(); });
add('POST', '/pages/sync', 'editor', () => P.syncPages());
add('GET', '/pages', 'editor', (c) => { Q.ensureChecks(); return P.listPages(c.query); });
// Quality check for every page now, even if nothing changed (for example after the date moved on).
add('POST', '/pages/check', 'editor', () => Q.checkAll());
// Publishing. Editors publish: a page that fails the check can only go live as noindex.
add('POST', '/pages/publish-ready', 'editor', (c) => Q.publishReady(c.user.name));
add('POST', '/pages/:id/publish', 'editor', (c) => Q.publishPage(c.id, { noindex: c.body.noindex === true }, c.user.name));
add('POST', '/pages/:id/unpublish', 'editor', (c) => Q.unpublishPage(c.id, c.user.name));
add('GET', '/pages/:id', 'editor', (c) => {
  Q.ensureChecks();
  const p = P.readPage(c.id);
  if (!p) throw new AppError(`No page with id ${c.params.id}`, 404);
  return p;
});
// Preview of any planned page, drafts included. Always noindex and never cached.
add('GET', '/pages/:id/preview', 'editor', (c) => {
  const r = R.previewPage(c.id, new URL(c.url).origin);
  if (!r) throw new AppError(`No page with id ${c.params.id}`, 404);
  return new Response(r.html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex', 'X-Theme': r.theme || 'none', 'X-Theme-Fallback': r.fallback ? '1' : '0' } });
});
add('GET', '/redirects', 'editor', () => P.listRedirects());

// ---- admin only
add('GET', '/users', 'admin', () => A.listUsers());
add('POST', '/users', 'admin', (c) => A.saveUser(c.body, null, c.user.name));
add('PUT', '/users/:id', 'admin', (c) => A.saveUser(c.body, c.id, c.user.name));
add('GET', '/api-keys', 'admin', () => A.listApiKeys());
add('POST', '/api-keys', 'admin', (c) => A.createApiKey(c.body.name, c.user));
add('DELETE', '/api-keys/:id', 'admin', (c) => A.deleteApiKey(c.id, c.user));
add('GET', '/audit-log', 'admin', () => all('SELECT id, actor, action, detail, created_at FROM audit_log ORDER BY id DESC LIMIT 200'));

// ------------------------------------------------------------------ dispatcher
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data ?? { ok: true }), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });

// Browsers send Origin on every POST, PUT and DELETE; Sec-Fetch-Site covers older ones.
function sameOrigin(request, url) {
  const origin = request.headers.get('origin');
  if (origin) { try { return new URL(origin).host === url.host; } catch { return false; } }
  const site = request.headers.get('sec-fetch-site');
  return !site || site === 'same-origin' || site === 'none';
}
const cookieOf = (req, name) => (req.headers.get('cookie') || '').split(';').map((x) => x.trim()).find((x) => x.startsWith(name + '='))?.slice(name.length + 1);

async function handleApi(request, path, ip = '') {
  const url = new URL(request.url);
  const route = routes.find((r) => r.method === request.method && r.re.test(path));
  if (!route) {
    await request.arrayBuffer().catch(() => {});
    return json({ error: 'Not found' }, routes.some((r) => r.re.test(path)) ? 405 : 404);
  }

  const headers = {};
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  let params;
  try { params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(path.match(route.re)[i + 1])])); } catch { return json({ error: 'Bad request' }, 400); }
  const c = {
    params, query: Object.fromEntries(url.searchParams), body: {}, ip, url: request.url,
    login: (id) => { headers['Set-Cookie'] = `${COOKIE}=${encodeURIComponent(A.makeSession(id))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${14 * 86400}${secure}`; },
    logout: () => { headers['Set-Cookie'] = `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`; },
  };
  c.id = Number(c.params.id);

  try {
    if (!['GET', 'HEAD'].includes(request.method)) {
      const text = await request.text();
      if (text.length > 5e6) throw new AppError('Request too large', 413);
      if (text) { try { c.body = JSON.parse(text); } catch { throw new AppError('Invalid JSON'); } }
      if (!c.body || typeof c.body !== 'object' || Array.isArray(c.body)) throw new AppError('Send a JSON object');
    }
    if (route.access !== 'public') {
      const auth = request.headers.get('authorization') || '';
      const bearer = auth.startsWith('Bearer ');
      let cookie = ''; try { cookie = decodeURIComponent(cookieOf(request, COOKIE) || ''); } catch { /* bad cookie: signed out */ }
      c.user = bearer ? A.checkApiKey(auth.slice(7).trim()) : A.readSession(cookie);
      if (!c.user) return json({ error: 'Not signed in' }, 401);
      if (!A.allowed(c.user, route.access)) return json({ error: `This needs the ${route.access} role` }, 403);
      // Cookie-authenticated writes must come from our own pages (CSRF protection).
      if (!bearer && request.method !== 'GET' && !sameOrigin(request, url)) return json({ error: 'Cross-site request blocked' }, 403);
    } else if (request.method !== 'GET' && !sameOrigin(request, url)) return json({ error: 'Cross-site request blocked' }, 403);
    const out = await route.fn(c);
    // A few routes (the page preview) answer with HTML rather than JSON.
    if (out instanceof Response) return out;
    return json(out, 200, headers);
  } catch (e) {
    const f = friendlyError(e);
    if (!f) { console.error(e); return json({ error: 'Server error' }, 500); }
    return json({ error: f.message }, f.status || 400);
  }
}

module.exports = { handleApi, COOKIE };
