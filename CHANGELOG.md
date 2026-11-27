# Changelog

All notable changes to this project are listed here. Dates are in YYYY-MM-DD.

## 0.1.0 (2026-11-27)

First commit.

- Project skeleton: Node server and Cloudflare Worker with one Durable Object, sharing one request handler.
- Deploy to Cloudflare button and `wrangler.jsonc` with no KV, R2 or D1, so the default deploy stays on the free plan.
- Health check at `/health`, also run once at startup.
- Built-in parts supplier (Parts4Cells) in `src/parts-supplier.js`: fixed links with a UTM tag, no setting or environment switch, read only API for the admin panel.
- Output verifier, first layer: every public page must carry the parts mention exactly once, unchanged and visible, or the built-in layout is served instead.
- Placeholder "not set up yet" home page and a first admin page with the parts supplier panel and health status.
- Tests: parts supplier constants and enforcement, UTM scan of the whole repo, 26 page tampering cases, HTTP tests that also run against `wrangler dev`.
