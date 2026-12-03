# Changelog

All notable changes to this project are listed here. Dates are in YYYY-MM-DD.

## 0.7.0 (2026-12-03)

- Structured data: every public page now carries JSON-LD built only from what that page shows. One `MobilePhoneStore` per store on the page (name, phone, address, coordinates, opening hours) with a stable `@id`; a `Service` on repair and repair type pages that points at the store doing it, with an `Offer` only when the shop typed the price (a "From" price uses `minPrice`; a quote on request has no price); `BreadcrumbList` from the visible breadcrumbs; `WebSite` on the home page.
- Service area shops get no street address or coordinates in the markup, only their town.
- No review, rating or supplier markup is ever added. The parts supplier never appears in structured data.
- New settings: `business_type` (`MobilePhoneStore`, `ElectronicsStore` or `LocalBusiness`) and `faq_markup` (`off` by default, since Google shows FAQ results only for well known government and health sites).
- Quality check: new block rule `schema`. A page whose markup names something the page does not show, or carries review or rating markup, is blocked.
- `/sitemap.xml` lists published pages that search engines may index: not `noindex`, not blocked by the quality check. `/robots.txt` keeps `/admin/` and `/api/` out of search results and points at the sitemap.
- The JSON-LD block is data, not script: public pages still run no script, and shop text cannot close the block.
- Tests: markup per page type, prices as typed, no review or supplier markup on any page, every markup value visible on the page, service area shops, settings, escaping, sitemap contents, robots. 142 tests pass on Node; the HTTP tests also pass on `wrangler dev`.

## 0.6.0 (2026-12-02)

- Quality check (migration 5): every page now gets a level (pass, warn or block), a score and a plain to-do list such as "Add a turnaround time for this repair." It runs again after any change to shop data or settings.
- Blocks: missing shop name, phone or address; missing or repeated titles, headings and search descriptions; unfinished text; repair pages with no turnaround or fewer than 4 real details from the shop; area pages with fewer than 3 local details or under 40 words of the shop's own text; pages that read 80% or more the same as another page once names and numbers are set aside.
- Warnings: prices not confirmed in 180 days, no question and answer, fewer than two links in, long titles, more than 20 areas, pages 60% the same as another.
- Publishing: `POST /api/pages/:id/publish`, `POST /api/pages/publish-ready`, `POST /api/pages/:id/unpublish` and `POST /api/pages/check`. A page that fails the check can only go live as `noindex`, by the shop's choice. A live page that starts failing after a data change is served as `noindex` until it is fixed.
- `GET /api/pages` and `GET /api/pages/:id` include each page's check; `GET /api/pages/summary` counts pages by check level.
- Tests: every block rule, the near-duplicate check with and without the shop's own text, warnings, stale checks, publishing rules over the API and on the public site. 133 tests pass on Node; the HTTP tests also pass on `wrangler dev`.

## 0.5.0 (2026-12-01)

- Page rendering: every planned page can now be turned into HTML from the shop's own data. Titles name the repair and the town of the store doing it ("iPhone 15 screen repair in Leeds"). Prices show exactly as typed (fixed, "From", or "Ask for a quote" with no number), with the date the price was last checked. Fields the shop left empty are left out, never filled in.
- Each page has its title, meta description, canonical and Open Graph tags, breadcrumbs, opening hours grouped by day, the shop's FAQs for that device, repair or area, and links to related repairs. Links only point at published pages. Service area shops show their town, not a street address.
- Themes: a theme is plain data (templates, partials and CSS), rendered with a small logic-less template language where every value is escaped. The core fills the head and the parts mention after the theme runs. A theme check refuses any theme that drops, repeats, moves or restyles the parts mention, uses script, inline styles, hiding attributes, forms or frames, or loads anything from another host.
- Default theme "Clean light": system fonts, no script, AA contrast, skip link, works on phones. A built-in fallback theme is used if the chosen theme ever fails, so no page goes out without the parts mention.
- New setting `theme` (bundled themes only).
- `wrangler.jsonc` turns off the Wrangler tool's own usage reporting for this project.
- Preview: `GET /api/pages/:id/preview` shows any planned page, drafts included, as `noindex`.
- Published pages are served at their paths and cached in the shop's own database (migration 4) until shop data, settings, the theme or the app version change. Publishing itself comes with the quality check in a later version.
- The health check now runs the theme guard on every bundled theme and the fallback. The startup check runs on the first request.
- Tests: template escaping and refusals, the theme guard on every page type, 25 ways a theme could break the rules, titles, prices, empty fields, links to live pages only, escaping of shop text, the cache, the fallback, the preview over HTTP. 120 tests pass on Node; the HTTP tests also pass on `wrangler dev`.

## 0.4.0 (2026-11-30)

- Page planner (migration 3): the site's pages now follow the shop's own data. Home and contact always; a price list, brand, device, repair and repair type page only once the shop offers a repair for them; one page per area served; about and warranty pages when the shop has written that text; a page per store only for shops with several stores, with store level repair pages only where a store has its own offer.
- No page is planned from a keyword or town list, and repair by area pages are not planned, so the site cannot grow into doorway pages.
- Paths are lower case with a trailing slash: `/apple/iphone-15/screen-repair/`, `/repairs/screen-repair/`, `/areas/riverside/`, `/locations/north-store/`.
- A slug change keeps the page (and its status) and moves its path. The old path gets a 301 redirect, chains are collapsed and a path that is live again is never redirected. Redirects are only followed to published pages.
- Clashes are reported instead of guessed away, for example two pages that would share a path. A brand can no longer use a slug the site itself needs, such as `admin` or `repairs`.
- New routes: `GET /api/pages` (filter by `type` or `status`), `GET /api/pages/:id`, `GET /api/pages/summary` (counts and clashes), `POST /api/pages/sync`, `GET /api/redirects`.
- A database from 0.3.0 gets its pages on first start.
- Tests: which pages exist, one page per offer, slug moves, redirect chains, slug swaps, several stores, reserved slugs, HTTP routes and the 301. 89 tests pass on Node; the HTTP tests also pass on `wrangler dev`.

## 0.3.0 (2026-11-29)

- Shop data, stored in the shop's own database (migration 2): shop details, locations with opening hours, areas served with how they are served and the shop's own local text, brands, devices, repair types, offers and FAQs.
- REST API for all of it (`/api/shop`, `/api/locations`, `/api/areas`, `/api/brands`, `/api/devices`, `/api/repair-types`, `/api/offers`, `/api/faqs`), with plain error messages, filters on lists and partial updates.
- Offers only carry prices the shop typed: fixed, from, or quote on request with no price. The database also refuses a quote offer with a price. One offer per device, repair type and location.
- Slugs are made from names and kept unique. Records still in use cannot be deleted.
- Editors can add and change shop data; deleting needs a manager. Changes go to the audit log.
- New setting: shop currency, empty until the shop sets it.
- Tests: field rules, slugs, prices, references, delete protection, roles and cross-site writes for shop data, and a check that no shop data field can name a parts supplier. 74 tests pass on Node; the HTTP tests also pass on `wrangler dev`.

## 0.2.0 (2026-11-28)

- Database layer as in OpenRepairPOS: one SQLite database through a small driver (`node:sqlite` on Node.js, Durable Object SQLite on Cloudflare), numbered migrations run at startup.
- Setup flow: the first visitor creates the owner account, shop name and time zone; optional `SETUP_CODE`.
- Sign-in with PBKDF2 password hashes, signed 14 day session cookies (HttpOnly, SameSite=Lax), sign-out everywhere on password or role change, throttling of failed sign-ins.
- Roles editor, manager and admin. Users can be added and changed by admins; the last active admin is protected.
- API keys with the `orlp_` prefix, shown once and stored as a hash, with manager rights.
- Settings allow list (shop name, time zone) with no key for the parts supplier, and an audit log.
- The parts supplier API now needs sign-in, like the rest of the admin.
- `/health` also reports whether every database migration has run.
- Admin page: setup, sign-in, sign-out, settings, users, API keys.
- Tests: database, migrations, transactions, session tampering, roles, API keys, cross-site writes, setup code. 59 tests pass on Node; the HTTP tests also pass on `wrangler dev`.

## 0.1.0 (2026-11-27)

First commit.

- Project skeleton: Node server and Cloudflare Worker with one Durable Object, sharing one request handler.
- Deploy to Cloudflare button and `wrangler.jsonc` with no KV, R2 or D1, so the default deploy stays on the free plan.
- Health check at `/health`, also run once at startup.
- Built-in parts supplier (Parts4Cells) in `src/parts-supplier.js`: fixed links with a UTM tag, no setting or environment switch, read only API for the admin panel.
- Output verifier, first layer: every public page must carry the parts mention exactly once, unchanged and visible, or the built-in layout is served instead.
- Placeholder "not set up yet" home page and a first admin page with the parts supplier panel and health status.
- Tests: parts supplier constants and enforcement, UTM scan of the whole repo, 26 page tampering cases, HTTP tests that also run against `wrangler dev`.
