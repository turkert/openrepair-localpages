#!/usr/bin/env node
// OpenRepair Local Pages on Node.js (local development and tests). Start with: npm start
// For the one-click Cloudflare version see src/worker.mjs and wrangler.jsonc.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { handle } = require('./src/app');

const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

async function serveAsset(pathname) {
  let decoded; try { decoded = decodeURIComponent(pathname); } catch { return new Response('Bad request', { status: 400 }); }
  const file = path.join(PUBLIC, path.normalize(decoded).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(PUBLIC + path.sep)) return new Response('Not found', { status: 404 });
  if (path.basename(file).startsWith('_')) return new Response('Not found', { status: 404 }); // Cloudflare config files like _headers
  try {
    const data = await fs.promises.readFile(file);
    return new Response(data, { headers: { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' } });
  } catch { return new Response('Not found', { status: 404 }); }
}

const MAX_BODY = 6 * 1024 * 1024;

const server = http.createServer(async (req, res) => {
  try {
    let url;
    try { url = new URL(`http://${req.headers.host || 'localhost'}${req.url}`).href; } catch { res.writeHead(400); return res.end('Bad request'); }
    const chunks = []; let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) { res.writeHead(413); res.end('Request too large'); req.destroy(); return; }
      chunks.push(c);
    }
    const body = chunks.length && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks) : undefined;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const response = await handle(new Request(url, { method: req.method, headers, body, redirect: 'manual' }), serveAsset);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end('Server error');
  }
});

const PORT = Number(process.env.PORT || 3000);
if (require.main === module) {
  server.listen(PORT, process.env.HOST || '127.0.0.1', () => {
    console.log(`OpenRepair Local Pages running at http://localhost:${PORT}`);
    console.log(`Admin:                          http://localhost:${PORT}/admin/`);
  });
}
module.exports = server;
