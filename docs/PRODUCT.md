# OpenRepair Local Pages: product truth

What the app does today. The README, website and any guide must agree with this file. If a feature is not under "What it does today", do not claim it.

- **Version described:** 0.1.0
- **Last checked against the code:** 2026-11-27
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

## What it does today (0.1.0)

- Deploys to the shop's own Cloudflare account with the Deploy to Cloudflare button (one Worker, one Durable Object with SQLite; no KV, R2 or D1).
- Shows a "not set up yet" page at `/` with the parts mention.
- Health check at `/health`: confirms the parts supplier module is intact and a rendered page passes the output verifier.
- Admin page at `/admin/` with the parts supplier panel (catalog link, part search) and the health status.

## Not built yet (we're working on it)

Shop setup and users, data entry, CSV import, OpenRepairPOS price pull, page planner, quality check, themes, schema, sitemap, static export, REST API keys, webhooks, MCP server, analytics by provider, IndexNow, quote form.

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
