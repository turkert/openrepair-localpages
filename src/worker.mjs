// OpenRepair Local Pages on Cloudflare (the one-click "Deploy to Cloudflare" version).
// Admin files in public/ are served by Cloudflare directly; public pages, the API and /health come here.
// All shop data lives in one Durable Object with built-in SQLite: one shop per deployment,
// nothing to provision, and it all stays in the shop's own Cloudflare account.
import { DurableObject } from 'cloudflare:workers';
import { setDriver, migrate } from './db.js';
import { syncPages } from './planner.js';
import { durableDriver } from './drivers/durable.js';
import { handle } from './app.js';

export class Site extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    setDriver(durableDriver(ctx.storage));
    migrate();
    syncPages(); // a database from before the page plan gets its pages on first start
  }

  fetch(request) {
    return handle(request, (pathname) => this.env.ASSETS.fetch(new URL(pathname, request.url)), request.headers.get('cf-connecting-ip') || '');
  }
}

export default {
  fetch(request, env) {
    return env.SITE.get(env.SITE.idFromName('site')).fetch(request);
  },
};
