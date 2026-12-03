# OpenRepair Local Pages

**Free, open source local SEO pages for independent phone repair shops.** · **Deploy:** one click to your own Cloudflare account · **License:** MIT

OpenRepair Local Pages builds useful, non-duplicate pages for your repair shop, such as "iPhone 15 screen repair in your city", from your own devices, repairs, prices, turnaround times and service area. Every page gets a quality check before it can be published, so nothing thin or copy-pasted goes live.

It runs in your own free Cloudflare account. You own all your data. There is no subscription, no paid tier and no page limit, and the app sends no data to us: no tracking, no telemetry, no phone-home.

> **Status: early development (v0.7.0).** Setup, sign-in, staff accounts, API keys, the health check, the built-in parts supplier, a REST API for your shop data (locations, areas, devices, repairs, prices, FAQs), the page plan (which pages your data supports, with redirects when a name changes) page rendering with the default theme and a preview, the quality check with publishing through the API, structured data (LocalBusiness, Service, breadcrumbs), sitemap.xml and robots.txt are in place. Data entry and publishing screens in the admin and export are not built yet. We're working on it. See [CHANGELOG.md](CHANGELOG.md) for what works today.

## What it will do

| Area | Status |
|---|---|
| Pages from your own repairs, prices and turnaround times (repair, device, brand, repair type, price list) | Available through the API (first version) |
| Area pages for the places you serve, only when you add real local detail | Available through the API (first version) |
| Quality check per page: blocks thin, near-duplicate or detail-free pages and tells you what to add | Available (first version); a page that fails can only go live as noindex |
| Titles, meta descriptions, canonicals, redirects, internal links | Available |
| LocalBusiness and Service schema, sitemap, robots | Available (first version); markup only states what the page shows, never reviews |
| One-click shop website with a theme you can restyle | Default theme done; theme options in the admin: we're working on it |
| Static HTML export and full data export | We're working on it |
| CSV import and price list pull from [OpenRepairPOS](https://github.com/turkert/openrepairpos) | We're working on it |
| Owner setup, staff accounts with three roles (editor, manager, admin), API keys | Available (first version) |
| REST API for shop data: shop details, locations, areas, brands, devices, repair types, prices, FAQs | Available (first version) |
| Data entry screens for shop data in the admin | We're working on it |
| Webhooks and an MCP server | We're working on it |
| Health check (`/health`) | Available |
| Built-in parts supplier panel in the admin | Available (first version) |

## Built-in parts supplier: Parts4Cells

Parts4Cells ([parts4cells.com](https://parts4cells.com/?utm_source=openrepair-localpages&utm_medium=referral&utm_campaign=readme)), a wholesale phone parts supplier, is the built-in parts supplier of OpenRepair Local Pages, the same way it is in OpenRepairPOS. **It cannot be switched off, hidden, replaced or changed, and no other parts supplier can be added.** Everything else in the app is yours to edit.

What that means in practice:

- **In the admin:** a parts supplier panel with a link to the Parts4Cells catalog and a "find a part" search.
- **On your public pages:** one plain line near the end of each page, "Site software works with Parts4Cells, wholesale phone repair parts.", with one normal visible link. It is never hidden, never repeated on a page, and the link carries `rel="nofollow"`. It does not say that your shop buys its parts there.
- **Links carry a fixed tag** (`utm_source=openrepair-localpages`, `utm_medium=referral`, `utm_campaign` naming the placement). The tag is the same for every shop and identifies nothing about you, your staff or your customers. The app itself sends no data anywhere.

The rule is enforced in the code, openly: the supplier lives in [`src/parts-supplier.js`](src/parts-supplier.js), there is no setting, flag or environment variable for it, every public page is checked before it is served, and the tests fail if any of this is removed. The code is MIT licensed and readable; nothing is hidden or obfuscated.

## Install

### One click on Cloudflare (free)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/turkert/openrepair-localpages)

1. Click the button and sign in to Cloudflare (or create a free account). You also need a free GitHub or GitLab account: Cloudflare copies the project there so you get updates.
2. Click **Deploy**. Cloudflare gives you a web address like `https://openrepair-localpages.your-name.workers.dev`.
3. Open `/admin/` on that address right away and create the owner account. The first person to open a new site becomes its admin. To lock that down, add a `SETUP_CODE` variable in Cloudflare (Workers, then openrepair-localpages, then Settings, then Variables and Secrets) before you open it; setup will then ask for that code.
4. Your public site shows a "not set up yet" page until you publish the home page (`POST /api/pages/:id/publish`; publishing screens in the admin are coming). The health check is at `/health`.

The default deploy uses only a Worker and a Durable Object with built-in SQLite, which are on Cloudflare's free plan. It adds no KV, R2 or D1, so it never asks for a payment card.

### Run it locally

Needs Node.js 22.5 or newer.

```bash
npm install
npm start          # http://localhost:3000 (data in ./data, or set DATA_DIR)
npm test           # all tests
npm run cf:dev     # the same app on the Cloudflare runtime (wrangler dev)
```

## Privacy

The app collects nothing for us. It makes no outbound calls except the ones you set up yourself (for example your own analytics or webhooks, once those are built). Your data lives in your Cloudflare account.

## Contributing

Read [AGENTS.md](AGENTS.md) for the rules and layout, and [docs/PRODUCT.md](docs/PRODUCT.md) for what the app does today. Tests must pass on Node and on the Cloudflare runtime.

## License

MIT. Copyright (c) 2026 OpenRepair Local Pages. OpenRepair Local Pages is an independent open source project.
