// Admin app (vanilla JS, no build step). Strict CSP: no inline scripts, no inline handlers.
// Text from the database is always set with textContent, never as HTML.
const $ = (s) => document.querySelector(s);
const show = (id, on = true) => { $(id).hidden = !on; };

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || `Request failed (${r.status})`); e.status = r.status; throw e; }
  return data;
}
const formData = (form) => Object.fromEntries(new FormData(form).entries());
function fail(e) { $('#error').textContent = e.message; show('#error'); }
function clearError() { show('#error', false); }
function onSubmit(id, fn) {
  $(id).addEventListener('submit', async (ev) => {
    ev.preventDefault(); clearError();
    try { await fn(ev.target); } catch (e) { fail(e); }
  });
}
function cell(tr, text) { const td = document.createElement('td'); td.textContent = text; tr.append(td); }

async function loadUsers() {
  const users = await api('GET', '/api/users');
  const body = $('#users-list'); body.replaceChildren();
  for (const u of users) {
    const tr = document.createElement('tr');
    cell(tr, u.name); cell(tr, u.email); cell(tr, u.role); cell(tr, u.active ? 'Yes' : 'No');
    body.append(tr);
  }
}

async function loadKeys() {
  const keys = await api('GET', '/api/api-keys');
  const list = $('#keys-list'); list.replaceChildren();
  if (!keys.length) { const li = document.createElement('li'); li.className = 'muted'; li.textContent = 'No API keys yet.'; list.append(li); }
  for (const k of keys) {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = `${k.name} (${k.prefix}...) ${k.last_used_at ? `last used ${k.last_used_at}` : 'never used'} `;
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'link'; del.textContent = 'Revoke';
    del.setAttribute('aria-label', `Revoke ${k.name}`);
    del.addEventListener('click', async () => {
      if (!window.confirm(`Revoke the key "${k.name}"? Tools using it will stop working.`)) return;
      try { await api('DELETE', `/api/api-keys/${k.id}`); await loadKeys(); } catch (e) { fail(e); }
    });
    li.append(label, del); list.append(li);
  }
}

async function loadHealth() {
  const h = await fetch('/health').then((r) => r.json());
  const problems = [...h.checks.parts_supplier.problems, ...(h.checks.database.problem ? [h.checks.database.problem] : [])];
  $('#health').textContent = h.ok
    ? 'All checks pass. Parts supplier module intact, one parts mention per page, links tagged, database up to date.'
    : `Problem found: ${problems.join(' ') || 'database migrations are not complete.'}`;
}

async function showApp(me) {
  show('#view-app'); show('#who');
  $('#who-name').textContent = `${me.name} (${me.role})`;

  // Parts supplier panel. The supplier is fixed, so this panel has nothing to switch or edit.
  const p = await api('GET', '/api/parts-supplier');
  $('#parts-about').textContent = p.about;
  $('#parts-catalog').href = p.catalog_url;

  const s = await api('GET', '/api/settings');
  $('#set-site').value = s.site_name; $('#set-tz').value = s.timezone;
  const canEdit = me.role === 'manager' || me.role === 'admin';
  for (const el of $('#settings-form').elements) el.disabled = !canEdit;
  if (!canEdit) $('#settings-msg').textContent = 'Only managers and admins can change settings.';

  if (me.role === 'admin') { show('#users-card'); show('#keys-card'); await loadUsers(); await loadKeys(); }
  await loadHealth();
}

function wire() {
  onSubmit('#setup-form', async (f) => {
    const body = formData(f);
    try { body.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* stays UTC */ }
    await api('POST', '/api/setup', body);
    window.location.reload();
  });
  onSubmit('#login-form', async (f) => { await api('POST', '/api/login', formData(f)); window.location.reload(); });
  $('#logout').addEventListener('click', async () => { try { await api('POST', '/api/logout', {}); } finally { window.location.reload(); } });
  $('#parts-search').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('#parts-q').value.trim();
    if (!q) return;
    try { const r = await api('GET', `/api/parts-supplier/search?q=${encodeURIComponent(q)}`); window.open(r.url, '_blank', 'noopener'); } catch (err) { fail(err); }
  });
  onSubmit('#settings-form', async (f) => { await api('PUT', '/api/settings', formData(f)); $('#settings-msg').textContent = 'Saved.'; });
  onSubmit('#user-form', async (f) => { await api('POST', '/api/users', formData(f)); f.reset(); await loadUsers(); });
  onSubmit('#key-form', async (f) => {
    const k = await api('POST', '/api/api-keys', formData(f));
    $('#new-key').textContent = `New key for ${k.name}: ${k.key} (copy it now, it will not be shown again)`;
    show('#new-key'); f.reset(); await loadKeys();
  });
}

async function load() {
  wire();
  const status = await api('GET', '/api/status');
  $('#version').textContent = `v${status.version}`;
  show('#loading', false);
  if (status.setup_required) { show('#view-setup'); show('#setup-code-row', status.setup_code_required); $('#setup-code').required = status.setup_code_required; return; }
  try { await showApp(await api('GET', '/api/me')); } catch (e) { if (e.status === 401) show('#view-login'); else throw e; }
}

load().catch((e) => { show('#loading', false); fail(new Error(`Could not reach the app. ${e.message}`)); });
