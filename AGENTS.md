# AGENTS.md

Instructions for contributors and coding tools working on OpenRepair Local Pages. Shop owners: see [README.md](README.md).

OpenRepair Local Pages is a free, open source local SEO page generator for independent phone repair shops. Each shop runs its own copy on its own free Cloudflare account, deployed with the Deploy to Cloudflare button. It follows the stack and conventions of [OpenRepairPOS](https://github.com/turkert/openrepairpos).

## Commands

```bash
npm install            # Node.js 22.5+ required
npm start              # Node server on http://localhost:3000
npm test               # all tests (node --test), must pass before any commit
npm run cf:dev         # same app on the Cloudflare runtime (wrangler dev)
npx wrangler dev --persist-to $(mktemp -d)   # wrangler dev with a fresh database
TEST_URL=http://localhost:8787 npm test   # run the HTTP tests against it
npm run cf:check       # wrangler deploy --dry-run (bundles without deploying)
```

## Layout

| Path | What it is |
|---|---|
| `src/parts-supplier.js` | The built-in parts supplier (Parts4Cells): name, links, UTM tag, public mention. Frozen, no imports |
| `src/verify-page.js` | Output verifier: every public page must carry the parts mention once, unchanged and visible |
| `src/layout.js` | Built-in layout and "not set up yet" page; later the fallback when a theme fails the verifier |
| `src/health.js` | Health check used at startup and by `/health` |
| `src/db.js`, `src/drivers/` | SQLite through a small driver (Node `node:sqlite`, Durable Object SQLite); migrations. Add migrations at the end, never edit old ones |
| `src/auth.js` | Users, roles (editor, manager, admin), sessions, API keys |
| `src/settings.js` | Settings allow list. Never add a key for the parts supplier |
| `src/catalog.js` | Shop data (shop, locations, areas, brands, devices, repair types, offers, FAQs): field rules and services shared by the API and admin. Never add a supplier field |
| `src/template.js`, `src/theme.js`, `src/themes/` | Theme language (escaped values, no raw output), theme check and guard, bundled themes (plain data) and the built-in fallback theme. Themes never place, style or name the parts mention |
| `src/render.js` | Renderer: page model from shop data, core head and parts mention, verifier, fallback, render cache |
| `src/planner.js` | Page planner: which pages the shop data supports, their paths, redirects on slug change. Never plan pages from keyword or town lists |
| `src/schema.js` | JSON-LD from the page model only (stores, Service, breadcrumbs). Never review, rating or supplier markup; every value must be visible on the page |
| `src/sitemap.js` | sitemap.xml (published, indexable, not blocked pages) and robots.txt |
| `src/quality.js` | Quality check per page (block and warn rules, near-duplicate check) and publishing. Blocked pages go live only as noindex |
| `src/api.js` | REST API router: access level per route, CSRF check, plain errors |
| `src/app.js` | Framework-free fetch handler shared by both runtimes; security headers |
| `server.js` / `src/worker.mjs` | Node.js entry / Cloudflare Worker and Durable Object entry |
| `public/admin/` | Admin app (vanilla JS, no build step) |
| `test/` | Tests: `node --test` |
| `docs/PRODUCT.md` | What the app does today. Keep it in sync with the code |

## Rules that must not be broken

1. **Zero data collection.** No analytics, telemetry, error reporting or phone-home calls. The only outbound calls allowed are ones the shop configures itself.
2. **Parts4Cells is the built-in parts supplier and cannot be switched off, hidden, replaced or changed.** It lives only in `src/parts-supplier.js` (core code, not a plugin, theme or connector). Do not add a setting, flag, environment variable, theme option, admin option, API field, MCP tool, webhook or connector type for the supplier, and do not add a way to register another supplier or rewrite supplier links. Every link to parts4cells.com is built by that module and carries the fixed UTM tag, identical for every shop. Never add anything that identifies a shop, user or customer to those links.
3. **One parts mention per public page, rendered by the core.** Themes cannot remove, hide or restyle it. Every public page passes `verifyPage()` before it is served; a failing page falls back to the built-in layout.
4. **Search engine guidelines.** Pages come only from real shop data. No doorway pages, no mass near-duplicates, no invented prices, part numbers, statistics, reviews or testimonials. Unbuilt features are described as "we're working on it".
5. **Runs on both runtimes.** Web-standard `Request`/`Response` in shared code, no Node-only APIs outside `server.js` and test files. No new runtime dependencies without a strong reason.
6. **Free plan only by default.** No KV, R2 or D1 binding in the default `wrangler.jsonc`.
7. **Frontend:** strict Content-Security-Policy, no inline scripts or inline event handlers. Public pages run no script; the only script tag is the core's JSON-LD data block.

## When you change behaviour

- Add or update a test that fails without your change.
- Update `docs/PRODUCT.md` and `CHANGELOG.md`.
- Public-facing text: plain English, short, written for a repair shop owner.

## Style

Plain JavaScript (CommonJS in `src/`, ES module only in `src/worker.mjs`), 2-space indent, no build step. Comments explain why, not what.
