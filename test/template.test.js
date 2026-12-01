// The theme template language: escaping, sections, partials, slots, and what it refuses.
const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/template');

const r = (src, data, opts) => T.render(T.parse(src), data, opts);

test('values are always escaped', () => {
  assert.equal(r('<p title="{{t}}">{{t}}</p>', { t: '<script>"x" & \'y\'</script>' }),
    '<p title="&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;">&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;</p>');
  assert.equal(r('{{a.b}}', { a: { b: 'x=`1`' } }), 'x&#61;&#96;1&#96;');
});

test('there is no raw output tag', () => {
  assert.throws(() => T.parse('{{{html}}}'), /raw output/);
  assert.throws(() => T.parse('{{& html}}'), /raw output/);
});

test('sections repeat lists, show set values and hide empty ones', () => {
  assert.equal(r('{{#xs}}[{{n}}]{{/xs}}', { xs: [{ n: 1 }, { n: 2 }] }), '[1][2]');
  assert.equal(r('{{#xs}}{{.}},{{/xs}}', { xs: ['a', 'b'] }), 'a,b,');
  assert.equal(r('{{#o}}{{n}}{{/o}}', { o: { n: 'yes' } }), 'yes');
  for (const v of [null, undefined, false, '', []]) assert.equal(r('{{#v}}shown{{/v}}{{^v}}empty{{/v}}', { v }), 'empty');
  assert.equal(r('{{#v}}shown{{/v}}{{^v}}empty{{/v}}', { v: 0 }), 'shown');
  // Inside a section names fall back to outer values.
  assert.equal(r('{{#xs}}{{n}}{{site}} {{/xs}}', { site: 'S', xs: [{ n: 1 }] }), '1S ');
});

test('objects and functions never print', () => {
  assert.equal(r('{{o}}{{f}}{{missing}}', { o: { a: 1 }, f: () => 'x' }), '');
});

test('partials, comments and slots', () => {
  assert.equal(r('{{! a note }}<b>{{> p}}</b>', { n: 'x' }, { partials: { p: T.parse('{{n}}') } }), '<b>x</b>');
  assert.equal(r('{{@head}}', {}, { slots: { head: 'MARK' } }), 'MARK');
  assert.throws(() => r('{{> nope}}', {}), /Unknown partial/);
  assert.throws(() => r('{{@nope}}', {}), /Unknown slot/);
});

test('a partial that includes itself fails instead of looping', () => {
  const p = T.parse('x{{> p}}');
  assert.throws(() => r('{{> p}}', {}, { partials: { p } }), /too deeply/);
});

test('broken templates are refused with a plain message', () => {
  assert.throws(() => T.parse('{{#a}}x'), /never closed/);
  assert.throws(() => T.parse('{{#a}}x{{/b}}'), /does not close/);
  assert.throws(() => T.parse('{{/a}}'), /does not close/);
  assert.throws(() => T.parse('{{a'), /not closed/);
  assert.throws(() => T.parse('{{a b}}'), /not a valid tag/);
  assert.throws(() => T.parse('{{constructor.prototype}}x{{a-b}}'), /not a valid tag/);
});

test('lookups never reach inherited properties', () => {
  assert.equal(r('{{constructor}}{{toString}}{{#__proto__}}x{{/__proto__}}', {}), '');
});
