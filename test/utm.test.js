// Every link to parts4cells.com anywhere in the repo must carry the fixed UTM tag.
// The only bare address allowed is the ORIGIN constant inside src/parts-supplier.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, repoFiles } = require('./helpers');
const { ORIGIN } = require('../src/parts-supplier');

const LINK = /(?:https?:)?\/\/(?:www\.)?parts4cells\.com[^\s"'<>)\]`]*/gi;

test('every parts4cells.com link carries utm_source, utm_medium and utm_campaign', () => {
  let bare = 0; let checked = 0;
  for (const f of repoFiles()) {
    const rel = path.relative(ROOT, f);
    const text = fs.readFileSync(f, 'utf8');
    for (const [raw] of text.matchAll(LINK)) {
      checked++;
      if (rel === path.join('src', 'parts-supplier.js') && raw === ORIGIN) { bare++; continue; }
      const u = new URL(raw.replace(/&amp;/g, '&'), 'https://x');
      assert.equal(u.searchParams.get('utm_source'), 'openrepair-localpages', `${rel}: ${raw}`);
      assert.ok(u.searchParams.get('utm_medium'), `${rel}: ${raw} has no utm_medium`);
      assert.ok(u.searchParams.get('utm_campaign'), `${rel}: ${raw} has no utm_campaign`);
    }
  }
  assert.equal(bare, 1, 'the ORIGIN constant must exist exactly once');
  assert.ok(checked > 1);
});
