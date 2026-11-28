// Users, sessions (signed cookies) and API keys, following OpenRepairPOS src/auth.js.
// Uses only node:crypto, which works on Node.js and on Cloudflare with nodejs_compat.
const crypto = require('node:crypto');
const { all, get, run, kvGet, kvSet, audit } = require('./db');
const { AppError } = require('./errors');

// admin: everything, including users and API keys. manager: publishing and settings (as those are built).
// editor: shop data and drafts.
const ROLES = ['editor', 'manager', 'admin'];
const RANK = { editor: 1, manager: 2, admin: 3 };
const SESSION_DAYS = 14;
const KEY_PREFIX = 'orlp_';

// The session secret is made once per shop and kept in its own database, unless SESSION_SECRET is set.
let SECRET = null;
function secret() {
  if (SECRET) return SECRET;
  SECRET = process.env.SESSION_SECRET || kvGet('session_secret');
  if (!SECRET) { SECRET = crypto.randomBytes(32).toString('hex'); kvSet('session_secret', SECRET); }
  return SECRET;
}
function resetSecretCache() { SECRET = null; }

// PBKDF2-SHA256. The iteration count is stored with each hash so it can be raised later.
const ITERATIONS = Number(process.env.PASSWORD_ITERATIONS) || 210000;
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `pbkdf2$${ITERATIONS}$${salt}$${crypto.pbkdf2Sync(pw, salt, ITERATIONS, 32, 'sha256').toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [kind, iter, salt, hash] = String(stored).split('$');
  if (kind !== 'pbkdf2' || !hash) return false;
  const test = crypto.pbkdf2Sync(pw, salt, Number(iter), 32, 'sha256');
  const want = Buffer.from(hash, 'hex');
  return want.length === test.length && crypto.timingSafeEqual(test, want);
}
// Always hash, even for an unknown email, so timing does not reveal which emails have accounts.
const DUMMY_HASH = `pbkdf2$${ITERATIONS}$00000000000000000000000000000000$${'0'.repeat(64)}`;

// 10 failed logins per email and address in 15 minutes. Keyed on both, so someone
// elsewhere cannot lock the owner out. The map is capped so it cannot grow without limit.
const failures = new Map();
function throttle(email, ip = '') {
  const k = `${String(email).toLowerCase()}|${ip}`; const now = Date.now();
  const list = (failures.get(k) || []).filter((t) => now - t < 15 * 60e3);
  if (list.length) failures.set(k, list); else failures.delete(k);
  if (list.length >= 10) throw new AppError('Too many attempts. Try again in 15 minutes.', 429);
  return () => {
    if (failures.size > 5000) failures.delete(failures.keys().next().value);
    list.push(now); failures.set(k, list);
  };
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sign = (v) => crypto.createHmac('sha256', secret()).update(v).digest('base64url');

// Token: userId.sessionVersion.expiry.signature. Raising a user's session_version
// (sign out, password or role change, deactivation) ends all of that user's sessions.
function makeSession(userId) {
  const v = get('SELECT session_version FROM users WHERE id = ?', userId)?.session_version ?? 0;
  const payload = `${userId}.${v}.${Date.now() + SESSION_DAYS * 864e5}`;
  return `${payload}.${sign(payload)}`;
}
function readSession(token) {
  if (!token) return null;
  const parts = String(token).split('.');
  if (parts.length !== 4) return null;
  const good = Buffer.from(sign(parts.slice(0, 3).join('.')));
  const given = Buffer.from(parts[3]);
  if (good.length !== given.length || !crypto.timingSafeEqual(good, given)) return null;
  if (Number(parts[2]) < Date.now()) return null;
  const u = get('SELECT * FROM users WHERE id = ? AND active = 1', Number(parts[0]));
  if (!u || u.session_version !== Number(parts[1])) return null;
  return publicUser(u);
}
function endSessions(userId) { run('UPDATE users SET session_version = session_version + 1 WHERE id = ?', userId); }
const publicUser = (u) => (u ? { id: u.id, name: u.name, email: u.email, role: u.role } : null);

function needsSetup() { return get('SELECT COUNT(*) AS n FROM users').n === 0; }

function login(email, password, ip = '') {
  const fail = throttle(String(email || ''), ip);
  const u = get('SELECT * FROM users WHERE lower(email) = lower(?) AND active = 1', String(email || ''));
  const ok = checkPassword(String(password || ''), u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok) { fail(); throw new AppError('Wrong email or password', 401); }
  return publicUser(u);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function listUsers() { return all('SELECT id, name, email, role, active, created_at FROM users ORDER BY id'); }
function saveUser({ name, email, password, role, active } = {}, id = null, actor = '') {
  if (role && !ROLES.includes(role)) throw new AppError(`Role must be one of: ${ROLES.join(', ')}`);
  if (email && !EMAIL.test(email)) throw new AppError('Please enter a valid email address');
  if (password && String(password).length < 8) throw new AppError('Password must be at least 8 characters');
  if (name) name = String(name).trim().slice(0, 100);
  if (id) {
    const cur = get('SELECT * FROM users WHERE id = ?', id);
    if (!cur) throw new AppError('User not found', 404);
    if (email && get('SELECT 1 FROM users WHERE lower(email) = lower(?) AND id <> ?', email, id)) throw new AppError('A user with that email already exists');
    const losingAdmin = cur.role === 'admin' && cur.active && ((role && role !== 'admin') || (active !== undefined && !active));
    if (losingAdmin && get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").n <= 1) throw new AppError('You need at least one active admin');
    const sets = []; const vals = [];
    if (name) { sets.push('name = ?'); vals.push(name); }
    if (email) { sets.push('email = ?'); vals.push(email); }
    if (role) { sets.push('role = ?'); vals.push(role); }
    if (active !== undefined) { sets.push('active = ?'); vals.push(active ? 1 : 0); }
    if (password) { sets.push('password_hash = ?'); vals.push(hashPassword(String(password))); }
    // A new password, role or deactivation signs the user out everywhere.
    if (password || (role && role !== cur.role) || (active !== undefined && !!active !== !!cur.active)) sets.push('session_version = session_version + 1');
    if (sets.length) run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    audit(actor, 'user.update', `user ${id}`);
    return publicUser(get('SELECT * FROM users WHERE id = ?', id));
  }
  if (!name || !email || !password) throw new AppError('Name, email and password are required');
  if (get('SELECT 1 FROM users WHERE lower(email) = lower(?)', email)) throw new AppError('A user with that email already exists');
  const r = run('INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)', name, email, hashPassword(String(password)), role || 'editor');
  audit(actor, 'user.create', `user ${r.lastInsertRowid} as ${role || 'editor'}`);
  return publicUser(get('SELECT * FROM users WHERE id = ?', Number(r.lastInsertRowid)));
}

// API keys: shown once, stored only as a hash. For the REST API now and the MCP server later.
// A key acts with manager rights, as in OpenRepairPOS, so it cannot manage users or other keys.
function createApiKey(name, actor = {}) {
  const key = KEY_PREFIX + crypto.randomBytes(24).toString('base64url');
  const label = String(name || 'API key').trim().slice(0, 100) || 'API key';
  const r = run('INSERT INTO api_keys (name, prefix, key_hash, created_by) VALUES (?,?,?,?)', label, key.slice(0, 9), sha(key), actor.id || null);
  audit(actor.name, 'api_key.create', `key ${r.lastInsertRowid} (${label})`);
  return { id: Number(r.lastInsertRowid), key, name: label };
}
function listApiKeys() { return all('SELECT id, name, prefix, created_at, last_used_at FROM api_keys ORDER BY id DESC'); }
function deleteApiKey(id, actor = {}) {
  const r = run('DELETE FROM api_keys WHERE id = ?', id);
  if (!r.changes) throw new AppError('API key not found', 404);
  audit(actor.name, 'api_key.delete', `key ${id}`);
  return { ok: true };
}
function checkApiKey(key) {
  if (!key || !key.startsWith(KEY_PREFIX)) return null;
  const k = get('SELECT * FROM api_keys WHERE key_hash = ?', sha(key));
  if (!k) return null;
  run('UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?', k.id);
  return { id: null, name: `API: ${k.name}`, role: 'manager', api_key_id: k.id };
}

const allowed = (user, need) => !!user && (RANK[user.role] || 0) >= RANK[need];

module.exports = {
  ROLES, RANK, KEY_PREFIX, allowed, hashPassword, checkPassword, makeSession, readSession, endSessions,
  login, needsSetup, listUsers, saveUser, createApiKey, listApiKeys, deleteApiKey, checkApiKey, resetSecretCache,
};
