// Output verifier: a page must carry the parts mention exactly once, unchanged and visible.
const test = require('node:test');
const assert = require('node:assert');
const supplier = require('../src/parts-supplier');
const { verifyPage } = require('../src/verify-page');
const { page, notSetUpPage } = require('../src/layout');

const M = supplier.mentionHtml();
const wrap = (inner) => `<!doctype html><html><head><title>t</title></head><body><main><h1>Screen repair</h1>${inner}</main></body></html>`;
const href = supplier.publicUrl().replace(/&/g, '&amp;');

test('pages from the built-in layout pass', () => {
  assert.deepEqual(verifyPage(notSetUpPage()), { ok: true, problems: [] });
  assert.ok(verifyPage(page({ title: 'x', mainHtml: '<h1>x</h1>' })).ok);
  assert.ok(verifyPage(wrap(`<div class="foot">${M}</div>`)).ok);
});

const bad = {
  missing: wrap('<p>nothing</p>'),
  twice: wrap(M + M),
  'second supplier link': wrap(`${M}<a href="${href}">again</a>`),
  'changed href': wrap(M.replace('site_parts_mention', 'other')),
  'changed text': wrap(M.replace('wholesale phone repair parts', 'cheap parts')),
  'link dropped from text': wrap(M.replace(/<a [^>]*>Parts4Cells<\/a>/, 'Parts4Cells')),
  'in a comment': wrap(`<!-- ${M} -->`),
  'in noscript': wrap(`<noscript>${M}</noscript>`),
  'in template': wrap(`<template>${M}</template>`),
  'in script': wrap(`<script>/* ${M} */</script>`),
  'in style': wrap(`<style>/* ${M} */</style>`),
  'in textarea': wrap(`<textarea>${M}</textarea>`),
  'hidden attribute': wrap(`<div hidden>${M}</div>`),
  'aria-hidden': wrap(`<div aria-hidden="true">${M}</div>`),
  inert: wrap(`<section inert>${M}</section>`),
  'display none': wrap(`<div style="display: none">${M}</div>`),
  'visibility hidden': wrap(`<div style="color:red; visibility:hidden">${M}</div>`),
  'opacity 0': wrap(`<div style="opacity:0">${M}</div>`),
  'font size 0': wrap(`<span style="font-size:0px">${M}</span>`),
  'height 0': wrap(`<div style="height:0;overflow:hidden">${M}</div>`),
  'off screen': wrap(`<div style="position:absolute;left:-9999px">${M}</div>`),
  'closed details': wrap(`<details><summary>more</summary>${M}</details>`),
  'in svg': wrap(`<svg><foreignObject>${M}</foreignObject></svg>`),
  'in head': `<!doctype html><html><head>${M}</head><body><main></main></body></html>`,
  'reserved class reused': wrap(`${M}<p class="orlp-parts">fake</p>`),
  'inside an attribute': wrap(`<div title='${M}'></div>`),
};

for (const [name, html] of Object.entries(bad)) {
  test(`rejects: ${name}`, () => {
    const r = verifyPage(html);
    assert.equal(r.ok, false, name);
    assert.ok(r.problems.length > 0);
  });
}

test('closed hiding wrappers before the mention do not count', () => {
  assert.ok(verifyPage(wrap(`<div hidden>menu</div><!-- note --><script src="/a.js"></script><br/><img src=x alt="">${M}`)).ok);
  assert.ok(verifyPage(wrap(`<details open><summary>s</summary>${M}</details>`)).ok);
});
