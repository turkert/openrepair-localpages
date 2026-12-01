// Themes: every bundled theme passes the theme guard, and the check refuses themes that could drop,
// repeat, move or hide the parts mention, run script or load from another host.
const test = require('node:test');
const assert = require('node:assert');
const { BUNDLED, BUILTIN, PAGE_TYPES, checkTheme, guardTheme, applyTheme, sampleModel } = require('../src/theme');
const supplier = require('../src/parts-supplier');
const { verifyPage } = require('../src/verify-page');

const clone = (t) => JSON.parse(JSON.stringify(t));
const base = BUNDLED.default;

test('every bundled theme and the built-in fallback pass the theme guard on every page type', () => {
  for (const t of [...Object.values(BUNDLED), BUILTIN]) assert.deepEqual(guardTheme(t), [], t.name);
});

test('every bundled theme renders the parts mention exactly once, at the end of main', () => {
  for (const t of Object.values(BUNDLED)) {
    for (const type of PAGE_TYPES) {
      const html = applyTheme(t, type, sampleModel(), { head: '<title>x</title>', parts: supplier.mentionHtml() });
      assert.equal(html.split(supplier.mentionHtml()).length, 2, `${t.name} ${type}`);
      assert.ok(verifyPage(html).ok, `${t.name} ${type}`);
      assert.ok(/orlp-parts[\s\S]*<\/main>/.test(html) && !/<\/main>[\s\S]*orlp-parts/.test(html));
    }
  }
});

test('bundled themes are plain data with no script and nothing from other hosts', () => {
  for (const t of Object.values(BUNDLED)) {
    assert.deepEqual(clone(t), t);
    const text = JSON.stringify(t);
    assert.ok(!/<script|https?:\/\/|url\(|@import/i.test(text), t.name);
  }
});

const bad = (change, pattern) => {
  const t = clone(base); change(t);
  const problems = checkTheme(t);
  assert.ok(problems.some((p) => pattern.test(p)), `expected ${pattern} in ${JSON.stringify(problems)}`);
};

test('a theme that drops, repeats or hides the parts slot is refused', () => {
  bad((t) => { t.layout = t.layout.replace('{{@parts}}', ''); }, /@parts/);
  bad((t) => { t.layout = t.layout.replace('{{@parts}}', '{{@parts}}{{@parts}}'); }, /@parts/);
  bad((t) => { t.layout = t.layout.replace('{{@parts}}', '{{#nav}}{{@parts}}{{/nav}}'); }, /@parts/);
  bad((t) => { t.layout = t.layout.replace('{{@parts}}', '{{^nav}}{{@parts}}{{/nav}}'); }, /@parts/);
  bad((t) => { t.layout = t.layout.replace('{{@parts}}', '').replace('</footer>', '{{@parts}}</footer>'); }, /inside <main>/);
  bad((t) => { t.layout = t.layout.replace('{{@head}}', '').replace('<body>', '<body>{{@head}}'); }, /inside <head>/);
  bad((t) => { t.templates.repair += '{{@parts}}'; }, /Slots belong in the layout/);
  bad((t) => { t.partials.facts += '{{@head}}'; }, /Slots belong in the layout/);
  bad((t) => { t.layout = t.layout.replace('{{> content}}', ''); }, /content/);
});

test('a theme cannot hide, restyle or imitate the parts mention', () => {
  bad((t) => { t.css += '.orlp-parts{display:none}'; }, /reserved orlp-/);
  bad((t) => { t.layout = t.layout.replace('<main id="main" class="wrap">', '<main id="main" class="wrap" hidden>'); }, /hiding attribute/);
  bad((t) => { t.layout = t.layout.replace('<main id="main" class="wrap">', '<main id="main" style="display:none">'); }, /inline style/);
  bad((t) => { t.layout = t.layout.replace('<main id="main" class="wrap">', '<main aria-hidden="true">'); }, /hiding attribute/);
  bad((t) => { t.templates.home += '<p>Parts by Parts4Cells</p>'; }, /parts supplier name/);
  bad((t) => { t.css += 'a[href*=parts4cells]{color:#fff}'; }, /parts supplier name/);
});

test('a theme cannot run script or load anything from another host', () => {
  bad((t) => { t.templates.home += '<script>alert(1)</script>'; }, /tag that themes may not use/);
  bad((t) => { t.templates.home += '<img src="https://example.com/x.png">'; }, /loads something/);
  bad((t) => { t.templates.home += '<a href="javascript:alert(1)">x</a>'; }, /script link/);
  bad((t) => { t.templates.home += '<a href="/" onclick="x()">x</a>'; }, /event handler/);
  bad((t) => { t.templates.home += '<iframe></iframe>'; }, /tag that themes may not use/);
  bad((t) => { t.templates.home += '<link rel="stylesheet" href="https://example.com/a.css">'; }, /tag that themes may not use/);
  bad((t) => { t.templates.home += '<meta http-equiv="refresh" content="0;url=/x">'; }, /tag that themes may not use/);
  bad((t) => { t.templates.home += '<title>x</title>'; }, /tag that themes may not use/);
  bad((t) => { t.css += '@import "https://example.com/a.css";'; }, /@import/);
  bad((t) => { t.css += 'body{background:url(https://example.com/x.png)}'; }, /url\(\)/);
  bad((t) => { t.css += '</style><script>x</script>'; }, /closing tag/);
  bad((t) => { t.css += 'a{content:"\\2f"}'; }, /backslash/);
  bad((t) => { t.templates.home += '{{{raw}}}'; }, /raw output/);
});

test('a theme must be complete plain data', () => {
  bad((t) => { delete t.templates.warranty; }, /missing templates.warranty/);
  bad((t) => { t.partials.content = 'x'; }, /reserved partial/);
  bad((t) => { t.templates.home += '{{> missing}}'; }, /partial "missing"/);
  bad((t) => { t.name = 'Bad Name'; }, /theme name/);
  bad((t) => { t.layout = t.layout.replace('<html lang="{{lang}}">', '<html>'); }, /lang/);
  const t = clone(base); t.css = () => '';
  assert.ok(checkTheme(t).length);
  assert.deepEqual(checkTheme(null), ['A theme must be an object.']);
});

test('shop data cannot stand in for a slot', () => {
  const model = sampleModel();
  model.h1 = '\u0001orlp-parts-0000\u0001 {{@parts}}';
  const html = applyTheme(base, 'home', model, { head: '<title>x</title>', parts: supplier.mentionHtml() });
  assert.equal(html.split(supplier.mentionHtml()).length, 2);
});
