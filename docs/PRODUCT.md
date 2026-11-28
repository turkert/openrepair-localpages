# OpenRepair Local Pages: product truth

What the app does today. The README, website and any guide must agree with this file. If a feature is not under "What it does today", do not claim it.

- **Version described:** 0.2.0
- **Last checked against the code:** 2026-11-28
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

## What it does today (0.2.0)

- Deploys to the shop's own Cloudflare account with the Deploy to Cloudflare button (one Worker, one Durable Object with SQLite; no KV, R2 or D1).
- Shows a "not set up yet" page at `/` with the parts mention.
- Health check at `/health`: confirms the parts supplier module is intact, a rendered page passes the output verifier and every database migration has run.
- Keeps all data in one SQLite database: the Durable Object's built-in SQLite on Cloudflare, `node:sqlite` on Node.js. Schema changes run automatically as numbered migrations.
- Setup at `/admin/`: the first visitor creates the owner (admin) account, the shop name and time zone. Setup closes after that. An optional `SETUP_CODE` variable makes setup ask for a code.
- Sign-in with email and password. Passwords are stored as PBKDF2-SHA256 hashes. Sessions last 14 days in an HttpOnly cookie and end on sign-out, password change, role change or deactivation. 10 failed sign-ins per email and address in 15 minutes are blocked for 15 minutes.
- Staff accounts with three roles: editor (shop data, once built), manager (also settings), admin (also users and API keys). The last active admin cannot be removed.
- API keys (`orlp_...`) for the shop's own tools, created by an admin, shown once, stored only as a hash, revocable. A key has manager rights and cannot manage users or keys.
- Site settings through an allow list: shop name and time zone. Unknown keys are refused. There is no settings key for the parts supplier.
- Audit log of setup, user, settings and API key changes (admin only, `GET /api/audit-log`).
- Cross-site protection: signed-in writes must come from the site's own pages.
- Admin page at `/admin/` with setup, sign-in, the parts supplier panel (catalog link, part search), site settings, users, API keys and the health status.

## Not built yet (we're working on it)

Shop details and locations, data entry, CSV import, OpenRepairPOS price pull, page planner, quality check, themes, schema, sitemap, static export, REST API routes for shop data, webhooks, MCP server, analytics by provider, IndexNow, quote form.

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
