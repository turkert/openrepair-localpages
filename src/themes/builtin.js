// Built-in fallback theme. It is used only when the chosen theme fails the theme check or the output
// verifier, so it is kept separate from the bundled themes and as plain as possible.
const all = `<article>
<h1>{{h1}}</h1>
{{#price}}<p><strong>{{amount}}</strong>{{#kind_note}} {{kind_note}}{{/kind_note}}</p>{{#checked}}<p>{{checked}}</p>{{/checked}}{{/price}}
{{#facts}}<ul>{{#items}}<li>{{label}}: {{value}}</li>{{/items}}</ul>{{/facts}}
{{#sections}}<section>{{#heading}}<h2>{{heading}}</h2>{{/heading}}{{#paragraphs}}<p>{{.}}</p>{{/paragraphs}}</section>{{/sections}}
{{#tables}}<section><h2>{{heading}}</h2><ul>{{#rows}}<li>{{#href}}<a href="{{href}}">{{label}}</a>{{/href}}{{^href}}{{label}}{{/href}}: {{price}}{{#turnaround}}, {{turnaround}}{{/turnaround}}</li>{{/rows}}</ul></section>{{/tables}}
{{#faqs}}<section><h2>Questions</h2>{{#items}}<h3>{{question}}</h3>{{#answer}}<p>{{.}}</p>{{/answer}}{{/items}}</section>{{/faqs}}
{{#stores}}<section><h2>{{heading}}</h2>{{#items}}<h3>{{#href}}<a href="{{href}}">{{name}}</a>{{/href}}{{^href}}{{name}}{{/href}}</h3>{{#address}}<p>{{#lines}}{{.}}<br>{{/lines}}</p>{{/address}}{{#phone}}<p><a href="{{phone_href}}">{{phone}}</a></p>{{/phone}}{{#hours}}<ul>{{#rows}}<li>{{days}}: {{times}}</li>{{/rows}}</ul>{{/hours}}{{/items}}</section>{{/stores}}
{{#groups}}<section><h2>{{heading}}</h2><ul>{{#links}}<li><a href="{{href}}">{{label}}</a></li>{{/links}}</ul></section>{{/groups}}
</article>`;

module.exports = {
  name: 'builtin',
  label: 'Built-in',
  version: '1.0.0',
  layout: `<!doctype html>
<html lang="{{lang}}">
<head>
{{@head}}
</head>
<body>
<main>
<p><a href="{{site.href}}">{{site.name}}</a>{{#nav}} · <a href="{{href}}">{{label}}</a>{{/nav}}</p>
{{> content}}
{{@parts}}
</main>
</body>
</html>
`,
  templates: Object.fromEntries(['home', 'prices', 'brand', 'device', 'repair', 'repair_type', 'area', 'location', 'contact', 'about', 'warranty'].map((t) => [t, all])),
  partials: {},
  css: `body{margin:0;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1c2430;background:#fff}
main{max-width:44rem;margin:0 auto;padding:2rem 1rem}h1{font-size:1.75rem;line-height:1.25}
a{color:#0b57d0}a:focus-visible{outline:3px solid #0b57d0;outline-offset:2px}`,
};
