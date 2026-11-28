// Shared test helpers: start the Node server on a free port with a fresh database,
// or use TEST_URL (for example wrangler dev with a fresh --persist-to folder).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ADMIN = { name: 'Test Owner', email: 'owner@example.com', password: 'correct horse battery' };

async function startServer() {
  if (process.env.TEST_URL) return { base: process.env.TEST_URL.replace(/\/$/, ''), close() {} };
  if (!process.env.DATA_DIR) process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'orlp-test-'));
  const server = require('../server');
  if (!server.listening) { server.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); }
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

// A tiny client that keeps the session cookie and sends a same-origin header, like the admin app.
function client(base) {
  let cookie = '';
  const call = async (method, url, body, headers = {}) => {
    const h = { Origin: base, ...(cookie ? { cookie } : {}), ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const r = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, body: data, headers: r.headers };
  };
  return { call, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
}

// Signs in as the test admin, creating it first on a fresh site. Test files may run at the same time
// against one TEST_URL, so a lost setup race falls back to signing in.
async function adminClient(base) {
  const c = client(base);
  const s = await c.call('GET', '/api/status');
  if (s.body.setup_required) {
    const r = await c.call('POST', '/api/setup', { ...ADMIN, site_name: 'Test Phone Repair', setup_code: process.env.SETUP_CODE });
    if (r.status === 200) return c;
  }
  const r = await c.call('POST', '/api/login', { email: ADMIN.email, password: ADMIN.password });
  if (r.status !== 200) throw new Error(`Could not sign in as the test admin: ${JSON.stringify(r.body)}`);
  return c;
}

// Every text file in the repo that ships or documents the product.
function repoFiles(dir = ROOT) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.wrangler', 'data'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...repoFiles(p));
    else if (/\.(js|mjs|cjs|json|jsonc|md|html|css|txt|toml|yml|yaml)$|^_headers$|^\.env\.example$/.test(e.name) && e.name !== 'package-lock.json') out.push(p);
  }
  return out;
}

module.exports = { ROOT, ADMIN, startServer, client, adminClient, repoFiles };
