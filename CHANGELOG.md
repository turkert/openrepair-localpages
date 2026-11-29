# Changelog

All notable changes to this project are listed here. Dates are in YYYY-MM-DD.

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
