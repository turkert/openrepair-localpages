// Output verifier: runs on the final HTML of every public page before it is served or exported.
// It confirms the Parts4Cells mention is there exactly once, unchanged and visible.
//
// This is the first layer (markup). A later layer also checks theme CSS rules that target the
// placement; themes are data only and cannot add scripts, so markup and CSS are all there is to check.
const supplier = require('./parts-supplier');

const RAW_TEXT = new Set(['script', 'style', 'template', 'noscript', 'textarea', 'title', 'iframe', 'object', 'xmp']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// Elements a visitor never sees, whatever their content.
const NOT_RENDERED = new Set(['head', 'svg', 'math', 'dialog', 'select', 'datalist', 'option', 'map', 'canvas', 'audio', 'video']);

function parseAttrs(src) {
  const attrs = {};
  const re = /([^\s"'=<>/`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(src))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return attrs;
}

function hidingReason(tag, attrs) {
  if (NOT_RENDERED.has(tag)) return `inside <${tag}>`;
  if ('hidden' in attrs) return `inside <${tag} hidden>`;
  if ('inert' in attrs) return `inside <${tag} inert>`;
  if (String(attrs['aria-hidden']).toLowerCase() === 'true') return `inside <${tag} aria-hidden>`;
  if (tag === 'details' && !('open' in attrs)) return 'inside a closed <details>';
  const style = String(attrs.style || '').toLowerCase().replace(/\s+/g, '');
  if (style) {
    const rules = [
      /(^|;)display:none/, /(^|;)visibility:(hidden|collapse)/, /(^|;)opacity:0*(\.0*)?(;|$|!)/,
      /(^|;)font-size:0/, /(^|;)(max-)?height:0/, /(^|;)(max-)?width:0/, /(^|;)clip(-path)?:/,
      /(^|;)position:(absolute|fixed)/, /(^|;)(text-indent|left|top|right|bottom|margin[a-z-]*):-/,
      /(^|;)transform:/, /(^|;)color:transparent/, /(^|;)content-visibility:hidden/,
    ];
    if (rules.some((r) => r.test(style))) return `inside <${tag}> with a hiding style`;
  }
  return '';
}

// Returns the open elements around position `at`, or a reason the position is not rendered.
function contextAt(html, at) {
  const stack = [];
  let i = 0;
  while (i < at) {
    const lt = html.indexOf('<', i);
    if (lt === -1 || lt >= at) break;
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      if (end === -1 || end + 3 > at) return { reason: 'inside an HTML comment' };
      i = end + 3; continue;
    }
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const end = html.indexOf('>', lt);
      if (end === -1 || end >= at) return { reason: 'inside a markup declaration' };
      i = end + 1; continue;
    }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/.exec(html.slice(lt));
    if (!m) { i = lt + 1; continue; }
    const end = lt + m[0].length;
    if (end > at) return { reason: 'inside a tag' };
    const [, closing, rawTag, attrSrc] = m;
    const tag = rawTag.toLowerCase();
    i = end;
    if (closing) {
      const idx = stack.map((e) => e.tag).lastIndexOf(tag);
      if (idx !== -1) stack.length = idx;
      continue;
    }
    if (VOID.has(tag) || /\/\s*$/.test(attrSrc)) continue;
    if (RAW_TEXT.has(tag)) {
      const close = html.toLowerCase().indexOf(`</${tag}`, end);
      if (close === -1 || close >= at) return { reason: `inside <${tag}>` };
      i = close; continue;
    }
    stack.push({ tag, attrs: parseAttrs(attrSrc) });
  }
  return { stack };
}

function verifyPage(html) {
  const problems = [];
  html = String(html ?? '');
  const mention = supplier.mentionHtml();
  const links = html.match(/parts4cells\.com/gi) || [];
  const first = html.indexOf(mention);

  if (first === -1) problems.push('The parts supplier mention is missing or was changed.');
  else if (html.indexOf(mention, first + 1) !== -1) problems.push('The parts supplier mention appears more than once.');
  if (links.length !== 1) problems.push(`Expected exactly one link to the parts supplier, found ${links.length}.`);
  if (/class\s*=\s*["']?[^"'>]*\borlp-parts\b/i.test(html.replace(mention, ''))) problems.push('Another element uses the reserved parts mention class.');

  if (first !== -1) {
    const ctx = contextAt(html, first);
    if (ctx.reason) problems.push(`The parts supplier mention is not visible: ${ctx.reason}.`);
    else {
      if (!ctx.stack.some((e) => e.tag === 'body')) problems.push('The parts supplier mention is outside the page body.');
      for (const e of ctx.stack) {
        const why = hidingReason(e.tag, e.attrs);
        if (why) { problems.push(`The parts supplier mention is not visible: ${why}.`); break; }
      }
    }
  }
  return { ok: problems.length === 0, problems };
}

module.exports = { verifyPage };
