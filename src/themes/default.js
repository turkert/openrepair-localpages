// Default theme: clean and light. A theme is plain data (templates, partials and CSS), never code.
// Templates use the small language in src/template.js; every value is escaped. The core fills
// {{@head}} and {{@parts}} after the theme has run, and checks the result before it is served.
//
// Page model fields a theme can use: lang, site { name, href }, nav [ { label, href, current } ],
// crumbs { items [ { label, href } ] }, h1, price { amount, kind_note, checked }, facts { items [ { label, value } ] },
// sections [ { heading, paragraphs [] } ], tables [ { heading, rows [ { label, href, price, turnaround } ] } ],
// groups [ { heading, links [ { label, href } ] } ], faqs { items [ { question, answer [] } ] },
// stores { heading, items [ { name, href, address { lines [] }, phone, phone_href, hours { rows [ { days, times } ] } } ] },
// contact { phone, phone_href, email, email_href }, footer { year }.

const article = (order) => `<article class="page">
<h1>{{h1}}</h1>
${order.map((p) => `{{> ${p}}}`).join('\n')}
</article>`;

module.exports = {
  name: 'default',
  label: 'Clean light',
  version: '1.0.0',

  layout: `<!doctype html>
<html lang="{{lang}}">
<head>
{{@head}}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header"><div class="wrap">
<a class="site-name" href="{{site.href}}">{{site.name}}</a>
<nav aria-label="Main"><ul>{{#nav}}<li><a href="{{href}}"{{#current}} aria-current="page"{{/current}}>{{label}}</a></li>{{/nav}}</ul></nav>
</div></header>
<main id="main" class="wrap">
{{> crumbs}}
{{> content}}
{{@parts}}
</main>
<footer class="site-footer"><div class="wrap">
<p>{{site.name}}{{#contact}}{{#phone}} · <a href="{{phone_href}}">{{phone}}</a>{{/phone}}{{#email}} · <a href="{{email_href}}">{{email}}</a>{{/email}}{{/contact}}</p>
<p>&copy; {{footer.year}} {{site.name}}</p>
</div></footer>
</body>
</html>
`,

  templates: {
    home: article(['sections', 'groups', 'stores', 'faqs']),
    prices: article(['sections', 'tables']),
    brand: article(['groups', 'tables', 'stores']),
    device: article(['tables', 'faqs', 'groups', 'stores']),
    repair: article(['price', 'facts', 'sections', 'faqs', 'stores', 'groups']),
    repair_type: article(['sections', 'tables', 'faqs', 'stores']),
    area: article(['sections', 'facts', 'groups', 'faqs', 'stores']),
    location: article(['stores', 'tables', 'groups']),
    contact: article(['stores', 'facts']),
    about: article(['sections', 'facts']),
    warranty: article(['sections']),
  },

  partials: {
    crumbs: `{{#crumbs}}<nav class="crumbs" aria-label="Breadcrumb"><ol>{{#items}}<li>{{#href}}<a href="{{href}}">{{label}}</a>{{/href}}{{^href}}<span aria-current="page">{{label}}</span>{{/href}}</li>{{/items}}</ol></nav>{{/crumbs}}`,
    price: `{{#price}}<p class="price"><span class="amount">{{amount}}</span>{{#kind_note}} <span class="kind">{{kind_note}}</span>{{/kind_note}}</p>{{#checked}}<p class="checked">{{checked}}</p>{{/checked}}{{/price}}`,
    facts: `{{#facts}}<dl class="facts">{{#items}}<div><dt>{{label}}</dt><dd>{{value}}</dd></div>{{/items}}</dl>{{/facts}}`,
    sections: `{{#sections}}<section>{{#heading}}<h2>{{heading}}</h2>{{/heading}}{{#paragraphs}}<p>{{.}}</p>{{/paragraphs}}</section>{{/sections}}`,
    tables: `{{#tables}}<section><h2>{{heading}}</h2><table><thead><tr><th scope="col">Repair</th><th scope="col">Price</th><th scope="col">Turnaround</th></tr></thead><tbody>{{#rows}}<tr><th scope="row">{{#href}}<a href="{{href}}">{{label}}</a>{{/href}}{{^href}}{{label}}{{/href}}</th><td>{{price}}</td><td>{{turnaround}}</td></tr>{{/rows}}</tbody></table></section>{{/tables}}`,
    groups: `{{#groups}}<section><h2>{{heading}}</h2><ul class="links">{{#links}}<li><a href="{{href}}">{{label}}</a></li>{{/links}}</ul></section>{{/groups}}`,
    faqs: `{{#faqs}}<section class="faqs"><h2>Questions</h2>{{#items}}<h3>{{question}}</h3>{{#answer}}<p>{{.}}</p>{{/answer}}{{/items}}</section>{{/faqs}}`,
    stores: `{{#stores}}<section class="stores"><h2>{{heading}}</h2>{{#items}}<div class="store"><h3>{{#href}}<a href="{{href}}">{{name}}</a>{{/href}}{{^href}}{{name}}{{/href}}</h3>{{#address}}<p class="address">{{#lines}}{{.}}<br>{{/lines}}</p>{{/address}}{{#phone}}<p><a href="{{phone_href}}">{{phone}}</a></p>{{/phone}}{{#hours}}<table class="hours"><caption>Opening hours</caption><tbody>{{#rows}}<tr><th scope="row">{{days}}</th><td>{{times}}</td></tr>{{/rows}}</tbody></table>{{/hours}}</div>{{/items}}</section>{{/stores}}`,
  },

  // System fonts only. Colours meet WCAG AA contrast on white.
  css: `:root{--ink:#1c2430;--muted:#4a5565;--line:#d5dbe3;--accent:#0b57d0;--soft:#f4f6f9}
*{box-sizing:border-box}
body{margin:0;font:17px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--ink);background:#fff}
.wrap{max-width:52rem;margin:0 auto;padding:0 1rem}
a{color:var(--accent)}
a:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.skip{position:absolute;left:-999px;top:0;background:#fff;padding:.5rem 1rem}
.skip:focus{left:1rem}
.site-header{border-bottom:1px solid var(--line);background:var(--soft)}
.site-header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem 1.5rem;padding-top:.75rem;padding-bottom:.75rem}
.site-name{font-weight:700;font-size:1.15rem;color:var(--ink);text-decoration:none}
.site-header ul{display:flex;flex-wrap:wrap;gap:.25rem 1rem;list-style:none;margin:0;padding:0}
.site-header a[aria-current]{font-weight:700;color:var(--ink)}
main{padding-top:1rem;padding-bottom:2rem}
.crumbs ol{display:flex;flex-wrap:wrap;list-style:none;margin:0 0 1rem;padding:0;font-size:.9rem;color:var(--muted)}
.crumbs li+li::before{content:"/";margin:0 .5rem}
h1{font-size:2rem;line-height:1.2;margin:.5rem 0 1rem}
h2{font-size:1.35rem;margin:2rem 0 .75rem}
h3{font-size:1.1rem;margin:1.25rem 0 .25rem}
.price{font-size:1.5rem;margin:0}
.price .amount{font-weight:700}
.price .kind,.checked{font-size:.95rem;color:var(--muted)}
.checked{margin-top:.25rem}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(12rem,1fr));gap:.75rem;margin:1.5rem 0}
.facts div{background:var(--soft);border:1px solid var(--line);border-radius:6px;padding:.75rem}
.facts dt{font-size:.85rem;color:var(--muted)}
.facts dd{margin:0;font-weight:600}
table{border-collapse:collapse;width:100%;margin:.5rem 0}
th,td{text-align:left;padding:.5rem;border-bottom:1px solid var(--line);vertical-align:top}
thead th{font-size:.9rem;color:var(--muted)}
.links{columns:2 14rem;padding-left:1.2rem}
.store{margin-bottom:1.25rem}
.hours{width:auto}
.hours caption{text-align:left;font-weight:600;padding:.25rem 0}
.site-footer{border-top:1px solid var(--line);background:var(--soft);font-size:.95rem;color:var(--muted)}
.site-footer .wrap{padding-top:1rem;padding-bottom:1rem}`,
};
