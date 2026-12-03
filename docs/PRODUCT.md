# OpenRepair Local Pages: product truth

What the app does today. The README, website and any guide must agree with this file. If a feature is not under "What it does today", do not claim it.

- **Version described:** 0.7.0
- **Last checked against the code:** 2026-12-03
- **Source code:** https://github.com/turkert/openrepair-localpages
- **License:** MIT
- **Made by:** OpenRepair Local Pages, an independent open source project.

## In one sentence

OpenRepair Local Pages will build local SEO pages for an independent phone repair shop from the shop's own repairs, prices, turnaround times and service area, check every page for quality, and publish them as a site in the shop's own free Cloudflare account.

## What it costs

| | Cost |
|---|---|
| The software | Free. No subscription, no paid tier, no page limit. |
| Hosting on Cloudflare | Free on the Workers Free plan for a typical shop. Cloudflare's limits apply, such as 100,000 requests a day. |
| Optional extras the shop pays for directly | Its own domain name. |

## What it does today (0.7.0)

- Deploys to the shop's own Cloudflare account with the Deploy to Cloudflare button (one Worker, one Durable Object with SQLite; no KV, R2 or D1).
- Shows a "not set up yet" page at `/` with the parts mention until the home page is published.
- Health check at `/health`: confirms the parts supplier module is intact, a rendered page passes the output verifier, every bundled theme and the fallback theme pass the theme guard, and every database migration has run.
- Keeps all data in one SQLite database: the Durable Object's built-in SQLite on Cloudflare, `node:sqlite` on Node.js. Schema changes run automatically as numbered migrations.
- Setup at `/admin/`: the first visitor creates the owner (admin) account, the shop name and time zone. Setup closes after that. An optional `SETUP_CODE` variable makes setup ask for a code.
- Sign-in with email and password. Passwords are stored as PBKDF2-SHA256 hashes. Sessions last 14 days in an HttpOnly cookie and end on sign-out, password change, role change or deactivation. 10 failed sign-ins per email and address in 15 minutes are blocked for 15 minutes.
- Staff accounts with three roles: editor (shop data), manager (also settings), admin (also users and API keys). The last active admin cannot be removed.
- API keys (`orlp_...`) for the shop's own tools, created by an admin, shown once, stored only as a hash, revocable. A key has manager rights and cannot manage users or keys.
- Site settings through an allow list: site name, time zone, shop currency (a three letter code, empty until the shop sets it), theme, business type for structured data (`MobilePhoneStore` by default, or `ElectronicsStore` or `LocalBusiness`) and FAQ markup (`off` by default). Unknown keys are refused. There is no settings key for the parts supplier.
- Shop data through the REST API (`/api/...`, session or API key). Every value is entered by the shop; the app fills in nothing:
  - Shop details (`/api/shop`): name, phone, email, about text, year opened, payment methods, warranty terms, languages, service area only.
  - Locations (`/api/locations`): name, address, country code, coordinates, phone, opening hours per day.
  - Areas served (`/api/areas`): place name, kind (city, town, suburb, neighbourhood), serving location, how it is served (walk in, pickup and drop off, on site, mail in; at least one), travel, landmark and days notes, the shop's own local text.
  - Brands and devices (`/api/brands`, `/api/devices`), repair types with description and symptoms (`/api/repair-types`).
  - Offers (`/api/offers`): one per device, repair type and location. Price type fixed, from, or quote on request. A fixed or from offer needs a price and a currency (the offer's own or the shop currency); a quote offer has no price. Turnaround, warranty, part grade in the shop's words, in stock, last confirmed date (today if not given), source (manual, CSV, OpenRepairPOS).
  - FAQs (`/api/faqs`): question and answer for the whole shop or for one repair type, device, offer or area.
  - Each list supports `GET` (with filters such as `?device_id=3`), `POST`, `GET /:id`, `PUT /:id` (send only the fields that change) and `DELETE /:id`.
  - URL slugs are made from the name unless the shop sets one, and must be unique.
  - Editors can add and change shop data; deleting needs a manager. A record that other records still use cannot be deleted; the message says what uses it.
  - Every change is written to the audit log.
- Page plan (`/api/pages`): the list of pages the shop's data supports, kept up to date after every change. Each new page is checked (see the quality check below) and is then ready or blocked until the shop publishes it.
  - Always: home (`/`) and contact (`/contact/`).
  - Once the shop offers a repair: price list (`/prices/`), brand (`/apple/`), device (`/apple/iphone-15/`), repair (`/apple/iphone-15/screen-repair/`) and repair type (`/repairs/screen-repair/`) pages. Brands, devices and repair types with no offer get no page.
  - One page per area served (`/areas/riverside/`). No page combines a repair with an area.
  - About and warranty pages when the shop has written that text.
  - Shops with several stores: a page per store (`/locations/north-store/`), and store level repair pages (`/locations/north-store/apple/iphone-15/screen-repair/`) only where that store has its own offer.
  - When a slug changes the page keeps its status and moves; the old path answers with a 301 redirect to the new one once the page is published. Redirects never chain. `GET /api/redirects` lists them.
  - `GET /api/pages/summary` shows counts and clashes, such as two pages that would share a path. A brand cannot use a slug the site needs itself (for example `admin`, `repairs`, `areas`).
- Page rendering from the shop's own data:
  - Titles name the repair and the town of the store that does it: "iPhone 15 screen repair in Leeds". A shop wide page at a shop with stores in different towns names no town.
  - Prices exactly as typed: a fixed price, "From" a price, or "Ask for a quote" with no number, plus "Price last checked on" the offer's date. Empty fields are left out.
  - Title, meta description, canonical, Open Graph tags, breadcrumbs, opening hours grouped by day, the shop's FAQs for that repair, device, offer or area, store address (town only for service area shops) and links to related repairs. Links only go to published pages.
  - Default theme "Clean light": system fonts, no script, AA contrast, skip link, phone friendly. Chosen with the `theme` setting (bundled themes only).
  - Preview of any planned page, drafts included, at `GET /api/pages/:id/preview` (signed in, `noindex`).
  - Published pages are served at their own path and cached in the shop's database until data, settings, theme or app version change.
- Quality check for every page, run again after any change to shop data or settings (`POST /api/pages/check` runs it on demand). Each page gets a level (pass, warn or block), a score and a plain to-do list in `GET /api/pages`.
  - Blocks: shop name, a phone number and either a street address or service area only with a town or areas served; title, main heading and search description present and unique on the site; no unfinished text; structured data that matches the visible page; repair pages need a turnaround and at least 4 real details from the shop (a price, turnaround, warranty, part quality, a repair description, signs you may need it, a question and answer; "in stock" does not count because it is on by default); area pages need 3 local details and at least 40 words of the shop's own text; repair, device, repair type, area and store pages must not read 80% or more the same as another page once names and numbers are set aside (5 word runs).
  - Warnings (never stop a page): price not confirmed in the last 180 days, no question and answer where the page can show one, fewer than two other pages linking in, title over 60 characters, more than 20 areas, 60% or more the same as another page.
- Structured data (JSON-LD) on every public page, built only from what that page shows:
  - One store entry (type from the `business_type` setting) per store shown on the page, with a stable `@id`, name, phone, address with country code, coordinates and opening hours. Service area shops get their town as the area served and no street address or coordinates.
  - A `Service` on repair and repair type pages, pointing at the store that does it. An `Offer` only when the shop typed the price, in the offer's currency; a "From" price is a minimum price; a quote on request has no price.
  - `BreadcrumbList` from the breadcrumbs the page shows, and `WebSite` on the home page.
  - `FAQPage` only when the shop sets `faq_markup` to `on`.
  - Never review or rating markup, and never the parts supplier.
  - The quality check blocks a page whose markup names anything the page does not show.
- `/sitemap.xml`: published pages that search engines may index (not `noindex`, not blocked), home first. No last modified dates yet. `/robots.txt` keeps `/admin/` and `/api/` out and points at the sitemap.
- Publishing: `POST /api/pages/:id/publish` publishes a page that passes (with or without warnings). A blocked page is refused with its to-do list unless the shop sends `{"noindex": true}`; it then goes live with `noindex` and stays out of search results. `POST /api/pages/publish-ready` publishes every ready page at once, `POST /api/pages/:id/unpublish` takes a page down. A live page that starts failing the check after a data change stays reachable but is served as `noindex` until it is fixed. Every publish is in the audit log.
- Themes are plain data: templates in a small language where every value is escaped, partials and CSS. The core adds the page head and the parts mention after the theme runs. A theme that drops, repeats, moves, hides or restyles the mention, or uses script, forms, frames, inline styles or anything from another host, is refused. If the chosen theme fails, the page is rendered with the built-in fallback theme instead.
- Audit log of setup, user, settings and API key changes (admin only, `GET /api/audit-log`).
- Cross-site protection: signed-in writes must come from the site's own pages.
- Admin page at `/admin/` with setup, sign-in, the parts supplier panel (catalog link, part search), site settings, users, API keys and the health status.

## Not built yet (we're working on it)

Data entry screens for shop data in the admin, CSV import, OpenRepairPOS price pull, publishing screens in the admin, warning levels the shop can change, theme options in the admin, more themes, theme upload, last modified dates in the sitemap, static export, webhooks, MCP server, analytics by provider, IndexNow, quote form.

## Built-in parts supplier

Parts4Cells is the built-in parts supplier, as in OpenRepairPOS. It cannot be switched off, hidden, replaced or changed, and no other parts supplier can be added. It appears in two places, both rendered by core code:

| Placement | Where | Link tag (`utm_campaign`) |
|---|---|---|
| Parts supplier panel | Admin | `app_parts_panel` |
| Public mention | One line near the end of every public page: "Site software works with Parts4Cells, wholesale phone repair parts." One normal visible link with `rel="nofollow noopener"` | `site_parts_mention` |

All links carry `utm_source=openrepair-localpages` and `utm_medium=referral`. The tag is identical for every shop. The app sends no data anywhere.

## What it never does

- Collect data for us, or call any service the shop did not set up.
- Invent prices, part numbers, statistics, reviews or testimonials.
- Publish doorway pages or mass near-duplicate pages.
