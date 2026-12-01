// Themes: the bundled themes, the theme check, and turning a page model into HTML with a theme.
//
// A theme is plain data (templates, partials, CSS, a name and a version), never code. The core renders
// the theme first and then fills the slots it owns: {{@head}} (title, meta, canonical, styles) and
// {{@parts}} (the parts supplier mention). A theme cannot drop, repeat, move or restyle either one:
// checkTheme() refuses such a theme, and every page still goes through verifyPage() before it is served.
const T = require('./template');

const PAGE_TYPES = Object.freeze(['home', 'prices', 'brand', 'device', 'repair', 'repair_type', 'area', 'location', 'contact', 'about', 'warranty']);
const SLOTS = Object.freeze(['head', 'parts']);
const MAX_CSS = 30000;
const MAX_TEMPLATE = 20000;

// Markup a theme may not contain. Scripts, frames, forms and anything that loads from another host are
// the core's business or not allowed at all; title, meta and style come only through the head slot.
const BANNED_MARKUP = [
  [/<\s*\/?\s*(script|iframe|frame|frameset|object|embed|applet|link|base|meta|form|style|title|svg|math|template|noscript|portal|dialog)\b/i, 'tag that themes may not use'],
  [/\son[a-z]+\s*=/i, 'event handler attribute'],
  [/\sstyle\s*=/i, 'inline style attribute (put styles in the theme CSS)'],
  [/\s(hidden|inert|aria-hidden)\b/i, 'hiding attribute'],
  [/\s(src|srcset|poster|data|action|formaction|background)\s*=/i, 'attribute that loads something'],
  [/\shref\s*=\s*["']?\s*(javascript|data|vbscript):/i, 'script link'],
  [/parts4cells/i, 'parts supplier name (the core adds the parts mention itself)'],
  [/orlp-/i, 'reserved orlp- class name'],
];
const BANNED_CSS = [
  [/@import/i, '@import'], [/url\s*\(/i, 'url()'], [/expression\s*\(/i, 'expression()'], [/<\//, 'closing tag'],
  [/behavior\s*:|-moz-binding/i, 'scripted CSS'], [/\\/, 'backslash escapes'], [/orlp-/i, 'reserved orlp- class name'],
  [/parts4cells/i, 'parts supplier name'], [/@font-face/i, '@font-face (system fonts only)'],
];

const isPlainString = (v) => typeof v === 'string';

// Returns a list of problems in plain words. An empty list means the theme can be used.
function checkTheme(theme) {
  const problems = [];
  if (!theme || typeof theme !== 'object' || Array.isArray(theme)) return ['A theme must be an object.'];
  try { if (JSON.stringify(JSON.parse(JSON.stringify(theme))) !== JSON.stringify(theme)) problems.push('A theme must be plain data.'); } catch { problems.push('A theme must be plain data.'); }
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(theme.name || ''))) problems.push('The theme name must be lower case letters, digits and hyphens.');
  if (!/^\d+\.\d+\.\d+$/.test(String(theme.version || ''))) problems.push('The theme version must look like 1.0.0.');
  if (!isPlainString(theme.css)) problems.push('The theme needs a css text.');
  else {
    if (theme.css.length > MAX_CSS) problems.push(`The theme CSS is over ${MAX_CSS} characters.`);
    for (const [re, what] of BANNED_CSS) if (re.test(theme.css)) problems.push(`The theme CSS uses ${what}.`);
  }

  const sources = { layout: theme.layout };
  for (const t of PAGE_TYPES) sources[`templates.${t}`] = theme.templates?.[t];
  for (const [k, v] of Object.entries(theme.partials || {})) sources[`partials.${k}`] = v;
  if (theme.partials && (typeof theme.partials !== 'object' || Array.isArray(theme.partials))) problems.push('Theme partials must be an object.');
  if (theme.partials && Object.prototype.hasOwnProperty.call(theme.partials, 'content')) problems.push('"content" is a reserved partial name.');

  const trees = {};
  for (const [label, src] of Object.entries(sources)) {
    if (!isPlainString(src)) { problems.push(`The theme is missing ${label}.`); continue; }
    if (src.length > MAX_TEMPLATE) problems.push(`${label} is over ${MAX_TEMPLATE} characters.`);
    for (const [re, what] of BANNED_MARKUP) if (re.test(src)) problems.push(`${label} uses a ${what}.`);
    try { trees[label] = T.parse(src, label); } catch (e) { problems.push(e.message); }
  }

  // Slots go in the layout only, each exactly once and outside any section, so each renders exactly once.
  if (trees.layout) {
    for (const s of SLOTS) {
      const top = trees.layout.filter((n) => n.t === 'slot' && n.name === s).length;
      const anywhere = T.tags(trees.layout).filter((n) => n.t === 'slot' && n.name === s).length;
      if (anywhere !== 1 || top !== 1) problems.push(`The layout must place {{@${s}}} exactly once, outside any section.`);
    }
    const content = T.tags(trees.layout).filter((n) => n.t === 'partial' && n.name === 'content');
    if (content.length !== 1 || !trees.layout.includes(content[0])) problems.push('The layout must place {{> content}} exactly once, outside any section.');
    const src = theme.layout;
    const headAt = src.indexOf('{{@head}}'); const partsAt = src.indexOf('{{@parts}}');
    const between = (at, open, close) => at > src.search(open) && src.search(open) !== -1 && (src.search(close) === -1 || at < src.search(close));
    if (headAt !== -1 && !between(headAt, /<head\b/i, /<\/head>/i)) problems.push('{{@head}} must be inside <head>.');
    if (partsAt !== -1 && !between(partsAt, /<main\b/i, /<\/main>/i)) problems.push('{{@parts}} must be inside <main>, at the end of the main content.');
    if (!/<html\s[^>]*lang=/i.test(src)) problems.push('The layout needs <html lang="...">.');
  }
  for (const [label, tree] of Object.entries(trees)) {
    if (label === 'layout') continue;
    if (T.tags(tree).some((n) => n.t === 'slot')) problems.push(`${label} uses a slot. Slots belong in the layout.`);
  }
  for (const [label, tree] of Object.entries(trees)) {
    for (const n of T.tags(tree)) {
      if (n.t === 'partial' && n.name !== 'content' && !(theme.partials && Object.prototype.hasOwnProperty.call(theme.partials, n.name))) problems.push(`${label} uses a partial "${n.name}" the theme does not have.`);
      if (n.t === 'slot' && !SLOTS.includes(n.name)) problems.push(`${label} uses an unknown slot "${n.name}".`);
    }
  }
  return [...new Set(problems)];
}

// Parsed themes, cached by name and version.
const compiled = new Map();
function compile(theme) {
  const id = `${theme.name}@${theme.version}`;
  if (compiled.has(id) && compiled.get(id).src === theme) return compiled.get(id);
  const problems = checkTheme(theme);
  if (problems.length) throw new T.TemplateError(`Theme ${theme.name || '(no name)'} cannot be used: ${problems.join(' ')}`);
  const c = {
    src: theme, id,
    layout: T.parse(theme.layout, 'layout'),
    templates: Object.fromEntries(PAGE_TYPES.map((t) => [t, T.parse(theme.templates[t], `templates.${t}`)])),
    partials: Object.fromEntries(Object.entries(theme.partials || {}).map(([k, v]) => [k, T.parse(v, `partials.${k}`)])),
  };
  compiled.set(id, c);
  return c;
}

function nonce() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

// Renders one page. coreSlots holds the core's own markup for each slot. Slot markers carry a random
// value per render, so no shop data or theme text can stand in for them.
function applyTheme(theme, type, model, coreSlots) {
  if (!PAGE_TYPES.includes(type)) throw new T.TemplateError(`Unknown page type ${type}`);
  const c = compile(theme);
  const n = nonce();
  const markers = Object.fromEntries(SLOTS.map((s) => [s, `\u0001orlp-${s}-${n}\u0001`]));
  let html = T.render(c.layout, model, { partials: { ...c.partials, content: c.templates[type] }, slots: markers });
  for (const s of SLOTS) {
    const parts = html.split(markers[s]);
    if (parts.length !== 2) throw new T.TemplateError(`The theme placed the ${s} slot ${parts.length - 1} times`);
    html = parts.join(coreSlots[s] ?? '');
  }
  if (html.includes('\u0001')) throw new T.TemplateError('The theme output has a stray slot marker');
  return html;
}

// Sample page model with every field set, used by the theme guard and the health check.
function sampleModel() {
  const link = (label, href) => ({ label, href });
  return {
    lang: 'en', site: { name: 'Sample Phone Repair', href: '/' },
    nav: [{ label: 'Home', href: '/', current: true }, { label: 'Contact', href: '/contact/', current: false }],
    crumbs: { items: [link('Home', '/'), link('Sample', null)] },
    h1: 'Sample page', price: { amount: '$10', kind_note: 'note', checked: 'checked' },
    facts: { items: [{ label: 'Turnaround', value: 'Same day' }] },
    sections: [{ heading: 'Heading', paragraphs: ['One <b>&', 'Two'] }, { heading: null, paragraphs: ['Three'] }],
    tables: [{ heading: 'Prices', rows: [{ label: 'Row', href: '/x/', price: '$10', turnaround: '1 hour' }, { label: 'Row 2', href: null, price: 'Ask for a quote', turnaround: '' }] }],
    groups: [{ heading: 'Links', links: [link('A', '/a/')] }],
    faqs: { items: [{ question: 'Q?', answer: ['A.'] }] },
    stores: { heading: 'Visit us', items: [{ name: 'Store', href: '/s/', address: { lines: ['1 Road', 'Town'] }, phone: '+1 555', phone_href: 'tel:+1555', hours: { rows: [{ days: 'Monday', times: '09:00 to 17:00' }] } }] },
    contact: { phone: '+1 555', phone_href: 'tel:+1555', email: 'a@example.com', email_href: 'mailto:a@example.com' },
    footer: { year: '2026' },
  };
}

// The theme guard: the theme check, then every page type rendered with the sample model and passed
// through the output verifier. Used by the tests for every bundled theme and by the health check.
function guardTheme(theme) {
  const { verifyPage } = require('./verify-page');
  const { mentionHtml } = require('./parts-supplier');
  const problems = checkTheme(theme);
  if (problems.length) return problems;
  for (const type of PAGE_TYPES) {
    try {
      const html = applyTheme(theme, type, sampleModel(), { head: '<meta charset="utf-8"><title>Sample</title>', parts: mentionHtml() });
      for (const p of verifyPage(html).problems) problems.push(`${type} page: ${p}`);
    } catch (e) { problems.push(`${type} page: ${e.message}`); }
  }
  return problems;
}

// Bundled themes. Shops pick one in settings; uploading other themes comes later through the same check.
const BUNDLED = Object.freeze({ default: require('./themes/default') });
const BUILTIN = require('./themes/builtin'); // fallback when the chosen theme fails; not offered as a choice
const DEFAULT_THEME = 'default';

const themeByName = (name) => BUNDLED[name] || BUNDLED[DEFAULT_THEME];

module.exports = { PAGE_TYPES, SLOTS, BUNDLED, BUILTIN, DEFAULT_THEME, checkTheme, guardTheme, sampleModel, compile, applyTheme, themeByName };
