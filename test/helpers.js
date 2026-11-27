// Shared test helpers: start the Node server on a free port, or use TEST_URL (e.g. wrangler dev).
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

async function startServer() {
  if (process.env.TEST_URL) return { base: process.env.TEST_URL.replace(/\/$/, ''), close() {} };
  const server = require('../server');
  if (!server.listening) { server.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); }
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

// Every text file in the repo that ships or documents the product.
function repoFiles(dir = ROOT) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.wrangler', 'data'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...repoFiles(p));
    else if (/\.(js|mjs|cjs|json|jsonc|md|html|css|txt|toml|yml|yaml)$|^_headers$|^\.env\.example$/.test(e.name) && e.name !== 'package-lock.json') out.push(p);
  }
  return out;
}

module.exports = { ROOT, startServer, repoFiles };
