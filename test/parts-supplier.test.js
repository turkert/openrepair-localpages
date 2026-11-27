// The Parts4Cells module is a fixed part of the app. These tests fail if it is removed, changed,
// made configurable, or if anything else in the app builds its own supplier links.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, repoFiles } = require('./helpers');
const supplier = require('../src/parts-supplier');

const MODULE_FILE = path.join(ROOT, 'src', 'parts-supplier.js');

test('module exists, is frozen and keeps its fixed values', () => {
  assert.ok(fs.existsSync(MODULE_FILE), 'src/parts-supplier.js must exist');
  assert.ok(Object.isFrozen(supplier));
  assert.ok(Object.isFrozen(supplier.PLACEMENTS));
  assert.equal(supplier.NAME, 'Parts4Cells');
  assert.equal(supplier.UTM_SOURCE, 'openrepair-localpages');
  assert.equal(supplier.UTM_MEDIUM, 'referral');
  assert.deepEqual({ ...supplier.PLACEMENTS }, { ADMIN_PANEL: 'app_parts_panel', PUBLIC_MENTION: 'site_parts_mention' });
  assert.equal(supplier.publicUrl(), 'https://parts4cells.com/?utm_source=openrepair-localpages&utm_medium=referral&utm_campaign=site_parts_mention');
  assert.equal(supplier.catalogUrl(), 'https://parts4cells.com/?utm_source=openrepair-localpages&utm_medium=referral&utm_campaign=app_parts_panel');
  assert.equal(supplier.searchUrl('iPhone 15 screen'), 'https://parts4cells.com/catalogsearch/result/?q=iPhone+15+screen&utm_source=openrepair-localpages&utm_medium=referral&utm_campaign=app_parts_panel');
});

test('public mention markup is fixed: one visible, plain, nofollow link', () => {
  assert.equal(supplier.mentionHtml(),
    '<p class="orlp-parts">Site software works with <a href="https://parts4cells.com/?utm_source=openrepair-localpages&amp;utm_medium=referral&amp;utm_campaign=site_parts_mention" rel="nofollow noopener">Parts4Cells</a>, wholesale phone repair parts.</p>');
  assert.doesNotMatch(supplier.mentionHtml(), /sponsor/i);
});

test('a search term cannot overwrite the UTM tag', () => {
  const u = new URL(supplier.searchUrl('screen&utm_source=evil&utm_campaign=x'));
  assert.equal(u.searchParams.get('q'), 'screen&utm_source=evil&utm_campaign=x');
  assert.deepEqual(u.searchParams.getAll('utm_source'), ['openrepair-localpages']);
  assert.deepEqual(u.searchParams.getAll('utm_campaign'), ['app_parts_panel']);
  assert.equal(u.hostname, 'parts4cells.com');
});

test('module has no imports and reads no settings, environment, database or themes', () => {
  const src = fs.readFileSync(MODULE_FILE, 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(src, /\brequire\s*\(|\bimport\b/);
  assert.doesNotMatch(src, /process\.env|\benv\b|globalThis|getSettings|settings|\bdb\b|theme/i);
});

test('no other code builds supplier links or names the supplier domain', () => {
  for (const f of repoFiles(path.join(ROOT, 'src')).concat(repoFiles(path.join(ROOT, 'public')))) {
    if (f === MODULE_FILE) continue;
    assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /parts4cells\.com/i, `${path.relative(ROOT, f)} must use src/parts-supplier.js`);
  }
});

test('no setting, flag or environment variable exists for the parts supplier', () => {
  const wrangler = fs.readFileSync(path.join(ROOT, 'wrangler.jsonc'), 'utf8');
  assert.doesNotMatch(wrangler, /parts|supplier|p4c/i, 'wrangler.jsonc must not configure the supplier');
  for (const f of repoFiles(path.join(ROOT, 'src'))) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/(?:process\.env|env)\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
      assert.doesNotMatch(m[1], /parts|supplier|p4c/i, `${path.relative(ROOT, f)} reads ${m[1]}`);
    }
    assert.doesNotMatch(src, /supplier_(enabled|url|name|off|disable)|p4c_enabled|disable_?parts/i, `${path.relative(ROOT, f)} has a supplier switch`);
  }
});

test('changing the environment does not change the supplier', () => {
  process.env.PARTS_SUPPLIER = 'other'; process.env.P4C_ENABLED = '0';
  delete require.cache[require.resolve('../src/parts-supplier')];
  const fresh = require('../src/parts-supplier');
  assert.equal(fresh.NAME, 'Parts4Cells');
  assert.equal(fresh.publicUrl(), supplier.publicUrl());
  delete process.env.PARTS_SUPPLIER; delete process.env.P4C_ENABLED;
});

test('README and docs say plainly that Parts4Cells is built in and cannot be changed', () => {
  for (const f of ['README.md', 'docs/PRODUCT.md', 'AGENTS.md']) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.match(text, /Parts4Cells/, f);
    assert.match(text, /cannot be (switched off|changed|replaced)/i, f);
  }
});
