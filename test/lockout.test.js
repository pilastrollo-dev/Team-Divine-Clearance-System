const test = require('node:test');
const assert = require('node:assert');
const { requireActiveAccount } = require('../middleware/auth');

const run = async (activeMap, sessionUser) => {
  const mw = requireActiveAccount({ isActive: async (id) => activeMap[id] });
  const out = { next: false, redirect: null, destroyed: false };
  const req = { session: { user: sessionUser, destroy: (cb) => { out.destroyed = true; cb(); } } };
  await mw(req, { redirect: (u) => { out.redirect = u; } }, () => { out.next = true; });
  return out;
};

test('an account deactivated while logged in is signed out on the next request', async () => {
  const r = await run({ 5: false }, { id: 5 });
  assert.strictEqual(r.destroyed, true);
  assert.strictEqual(r.redirect, '/login?deactivated=1');
  assert.strictEqual(r.next, false);
});

test('active users and logged-out visitors pass through', async () => {
  assert.strictEqual((await run({ 5: true }, { id: 5 })).next, true);
  assert.strictEqual((await run({}, undefined)).next, true);
});
