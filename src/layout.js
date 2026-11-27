// Built-in layout. Until the theme engine lands it renders the "not set up yet" page, and later it is
// the fallback layout used when a theme fails the output verifier. The core, not the layout, adds the
// parts supplier mention, at the end of the main content.
const supplier = require('./parts-supplier');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CSS = `body{margin:0;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1c2430;background:#fff}
main{max-width:44rem;margin:0 auto;padding:2rem 1rem}h1{font-size:1.75rem;line-height:1.25}
a{color:#0b57d0}a:focus-visible{outline:3px solid #0b57d0;outline-offset:2px}
.orlp-parts{margin-top:3rem;padding-top:1rem;border-top:1px solid #d5dbe3;font-size:.95rem;color:#3d4757}`;

// mainHtml must already be escaped markup produced by core code.
function page({ title, mainHtml, noindex = false }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<style>${CSS}</style>
</head>
<body>
<main>
${mainHtml}
${supplier.mentionHtml()}
</main>
</body>
</html>
`;
}

function notSetUpPage() {
  return page({
    title: 'Site not set up yet',
    noindex: true,
    mainHtml: '<h1>This repair shop site is not set up yet</h1>\n<p>The owner can finish setup in the admin at <a href="/admin/">/admin/</a>.</p>',
  });
}

module.exports = { page, notSetUpPage, esc };
