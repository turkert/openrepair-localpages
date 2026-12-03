// Shop settings. Only keys on this allow list can be read or written; anything else is refused.
// There is no key for the parts supplier and there must never be one (see AGENTS.md rule 2):
// test/settings.test.js fails if a key that could name, hide or switch a supplier is added.
const { all, run, tx, audit, clearRenderCache } = require('./db');
const { BUNDLED, DEFAULT_THEME } = require('./theme');
const { AppError } = require('./errors');
const { BUSINESS_TYPES } = require('./schema');

const KEYS = {
  site_name: { max: 100, default: '' },
  timezone: { max: 64, default: 'UTC', check: (v) => { new Intl.DateTimeFormat('en-US', { timeZone: v }); } },
  // Which bundled theme the public site uses. Themes are data and every page is checked before it is served.
  theme: { max: 40, default: DEFAULT_THEME, check: (v) => { if (!Object.prototype.hasOwnProperty.call(BUNDLED, v)) throw new Error('bad'); } },
  // The schema.org type for each store in the page markup. MobilePhoneStore fits most repair shops.
  business_type: { max: 40, default: BUSINESS_TYPES[0], check: (v) => { if (!BUSINESS_TYPES.includes(v)) throw new Error('bad'); } },
  // FAQPage markup. Off by default: Google shows FAQ results only for well known government and health sites.
  faq_markup: { max: 3, default: 'off', check: (v) => { if (!['on', 'off'].includes(v)) throw new Error('bad'); } },
  // Used for offers that do not name their own currency. Empty until the shop sets it: never guessed.
  currency: { max: 3, default: '', upper: true, check: (v) => { if (!/^[A-Z]{3}$/.test(v)) throw new Error('bad'); } },
};

function getSettings() {
  const out = Object.fromEntries(Object.entries(KEYS).map(([k, d]) => [k, d.default]));
  for (const r of all('SELECT key, value FROM settings')) if (r.key in KEYS) out[r.key] = r.value;
  return out;
}

function updateSettings(patch = {}, actor = '') {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new AppError('Send settings as an object');
  const unknown = Object.keys(patch).filter((k) => !(k in KEYS));
  if (unknown.length) throw new AppError(`Unknown setting: ${unknown.join(', ')}`);
  const clean = {};
  for (const [k, v] of Object.entries(patch)) {
    let s = String(v ?? '').trim();
    if (KEYS[k].upper) s = s.toUpperCase();
    if (s.length > KEYS[k].max) throw new AppError(`${k} is too long (at most ${KEYS[k].max} characters)`);
    if (s && KEYS[k].check) { try { KEYS[k].check(s); } catch { throw new AppError(`${k} is not valid`); } }
    clean[k] = s;
  }
  tx(() => {
    for (const [k, v] of Object.entries(clean)) run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v);
    if (Object.keys(clean).length) clearRenderCache();
  });
  if (Object.keys(clean).length) audit(actor, 'settings.update', Object.keys(clean).join(', '));
  return getSettings();
}

module.exports = { KEYS: Object.freeze(Object.keys(KEYS)), getSettings, updateSettings };
