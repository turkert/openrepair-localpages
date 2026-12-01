// A small logic-less template language for themes. Themes are data, never code, so this is the only
// thing that turns a theme into markup, and it is kept deliberately weak:
//
//   {{name}}  {{a.b}}  {{.}}       a value, always HTML escaped (there is no raw output tag)
//   {{#name}}...{{/name}}          a section: repeated for each item of a list, shown once for any other
//                                  value that is set; inside it, names are looked up on the item first
//   {{^name}}...{{/name}}          shown only when the value is empty, false or missing
//   {{> name}}                     a partial from the same theme
//   {{@name}}                      a slot the core fills after the theme has run (head, parts)
//   {{! note }}                    a comment, not output
//
// Templates cannot run script, read settings or produce markup from data: every value is escaped,
// and the core's own markup only ever arrives through slots.

// Control characters are dropped: they have no place in a page, and the core uses one to mark slots.
const esc = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/[&<>"'`=]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;', '=': '&#61;' }[c]));

const NAME = /^(\.|[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)*)$/;
const MAX_DEPTH = 12; // nested partials, so a partial that includes itself fails instead of looping

class TemplateError extends Error {}

// Parses once into a tree: strings and { t: 'var' | 'section' | 'inverted' | 'partial' | 'slot', name, kids }.
function parse(src, label = 'template') {
  src = String(src ?? '');
  const root = []; const stack = [{ name: null, kids: root }];
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf('{{', i);
    if (open === -1) { stack.at(-1).kids.push(src.slice(i)); break; }
    if (open > i) stack.at(-1).kids.push(src.slice(i, open));
    const close = src.indexOf('}}', open + 2);
    if (close === -1) throw new TemplateError(`${label}: a {{ tag is not closed`);
    const raw = src.slice(open + 2, close).trim();
    i = close + 2;
    const sigil = raw[0];
    if (sigil === '!') continue;
    if (sigil === '{' || sigil === '&') throw new TemplateError(`${label}: raw output tags are not allowed`);
    const name = '#^/>@'.includes(sigil) ? raw.slice(1).trim() : raw;
    if (!NAME.test(name)) throw new TemplateError(`${label}: "{{${raw}}}" is not a valid tag`);
    const kids = stack.at(-1).kids;
    if (sigil === '#' || sigil === '^') {
      const node = { t: sigil === '#' ? 'section' : 'inverted', name, kids: [] };
      kids.push(node); stack.push(node);
    } else if (sigil === '/') {
      if (stack.length === 1 || stack.at(-1).name !== name) throw new TemplateError(`${label}: {{/${name}}} does not close an open section`);
      stack.pop();
    } else if (sigil === '>') kids.push({ t: 'partial', name });
    else if (sigil === '@') kids.push({ t: 'slot', name });
    else kids.push({ t: 'var', name });
  }
  if (stack.length > 1) throw new TemplateError(`${label}: {{#${stack.at(-1).name}}} is never closed`);
  return root;
}

function lookup(ctxs, name) {
  if (name === '.') return ctxs.at(-1);
  const [first, ...rest] = name.split('.');
  for (let i = ctxs.length - 1; i >= 0; i--) {
    const c = ctxs[i];
    if (c && typeof c === 'object' && Object.prototype.hasOwnProperty.call(c, first)) {
      let v = c[first];
      for (const k of rest) v = v && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, k) ? v[k] : undefined;
      return v;
    }
  }
  return undefined;
}

const empty = (v) => v === undefined || v === null || v === false || v === '' || (Array.isArray(v) && v.length === 0);

// partials: { name: tree }, slots: { name: string } where each string is a marker the caller replaces later.
function renderTree(tree, ctxs, env, depth) {
  let out = '';
  for (const n of tree) {
    if (typeof n === 'string') { out += n; continue; }
    if (n.t === 'var') {
      const v = lookup(ctxs, n.name);
      if (v !== null && v !== undefined && typeof v !== 'object' && typeof v !== 'function') out += esc(v);
    } else if (n.t === 'section') {
      const v = lookup(ctxs, n.name);
      if (empty(v)) continue;
      if (Array.isArray(v)) for (const item of v) out += renderTree(n.kids, [...ctxs, item], env, depth);
      else out += renderTree(n.kids, typeof v === 'object' ? [...ctxs, v] : ctxs, env, depth);
    } else if (n.t === 'inverted') {
      if (empty(lookup(ctxs, n.name))) out += renderTree(n.kids, ctxs, env, depth);
    } else if (n.t === 'partial') {
      const p = env.partials[n.name];
      if (!p) throw new TemplateError(`Unknown partial "${n.name}"`);
      if (depth >= MAX_DEPTH) throw new TemplateError('Partials are nested too deeply');
      out += renderTree(p, ctxs, env, depth + 1);
    } else if (n.t === 'slot') {
      if (!(n.name in env.slots)) throw new TemplateError(`Unknown slot "${n.name}"`);
      out += env.slots[n.name];
    }
  }
  return out;
}

function render(tree, data, { partials = {}, slots = {} } = {}) {
  return renderTree(tree, [data], { partials, slots }, 0);
}

// Every tag name used in a tree, for the theme check.
function tags(tree, out = []) {
  for (const n of tree) {
    if (typeof n === 'string') continue;
    out.push(n);
    if (n.kids) tags(n.kids, out);
  }
  return out;
}

module.exports = { parse, render, tags, esc, TemplateError };
