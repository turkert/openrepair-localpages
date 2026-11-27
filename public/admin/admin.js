// Admin app (vanilla JS, no build step). Strict CSP: no inline scripts, no inline handlers.
const $ = (s) => document.querySelector(s);
const getJson = async (url) => { const r = await fetch(url, { headers: { Accept: 'application/json' } }); return r.json(); };

async function load() {
  const status = await getJson('/api/status');
  $('#version').textContent = `v${status.version}`;

  // Parts supplier panel. The supplier is fixed, so this panel has nothing to switch or edit.
  const p = await getJson('/api/parts-supplier');
  $('#parts-about').textContent = p.about;
  $('#parts-catalog').href = p.catalog_url;
  $('#parts-search').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('#parts-q').value.trim();
    if (!q) return;
    const r = await getJson(`/api/parts-supplier/search?q=${encodeURIComponent(q)}`);
    if (r.url) window.open(r.url, '_blank', 'noopener');
  });

  const h = await fetch('/health').then((r) => r.json());
  const parts = h.checks.parts_supplier;
  $('#health').textContent = h.ok
    ? 'All checks pass. Parts supplier module intact, one parts mention per page, links tagged.'
    : `Problem found: ${parts.problems.join(' ')}`;
}

load().catch(() => { $('#health').textContent = 'Could not reach the app.'; });
