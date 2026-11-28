// The optional SETUP_CODE variable: without the code nobody can create the first admin.
// Node only, because the code is set in this process before the server starts.
const test = require('node:test');
const assert = require('node:assert');

test('setup asks for the setup code when SETUP_CODE is set', { skip: !!process.env.TEST_URL }, async () => {
  process.env.SETUP_CODE = 'counter-4471';
  const { startServer, client } = require('./helpers');
  const srv = await startServer();
  try {
    const c = client(srv.base);
    const s = await c.call('GET', '/api/status');
    assert.equal(s.body.setup_required, true);
    assert.equal(s.body.setup_code_required, true);
    const user = { name: 'Owner', email: 'owner@example.com', password: 'long-password-1' };
    assert.equal((await c.call('POST', '/api/setup', user)).status, 403);
    assert.equal((await c.call('POST', '/api/setup', { ...user, setup_code: 'wrong' })).status, 403);
    assert.equal((await c.call('GET', '/api/status')).body.setup_required, true);
    const ok = await c.call('POST', '/api/setup', { ...user, setup_code: 'counter-4471', site_name: 'Corner Phone Fix', timezone: 'Europe/Istanbul' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.role, 'admin');
    const after = (await c.call('GET', '/api/status')).body;
    assert.equal(after.setup_required, false);
    assert.equal(after.setup_code_required, false);
    assert.equal(after.site_name, 'Corner Phone Fix');
  } finally { srv.close(); delete process.env.SETUP_CODE; }
});
