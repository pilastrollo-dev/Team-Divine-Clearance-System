const test = require('node:test');
const assert = require('node:assert');

// Keep the test independent of a developer's real .env file (and of dotenv being installed).
const Module = require('module'); const realLoad = Module._load;
Module._load = function (request, ...rest) { return request === 'dotenv' ? { config() {} } : realLoad.call(this, request, ...rest); };

function load(env) {
  for (const k of ['MAIL_PROVIDER', 'MAIL_API_KEY', 'MAIL_FROM', 'MAIL_FROM_NAME']) delete process.env[k];
  Object.assign(process.env, { APP_URL: 'https://clearance.example.edu', ...env });
  for (const k of Object.keys(require.cache)) if (/[\\/](config|services[\\/]mailer)\.js$/.test(k)) delete require.cache[k];
  return require('../services/mailer');
}
function fakeFetch(handler) {
  const calls = [];
  global.fetch = async (url, opts) => { calls.push({ url, opts, body: JSON.parse(opts.body) }); return handler(url, opts, calls.length); };
  return calls;
}
const okRes = () => ({ ok: true, status: 201, json: async () => ({}) });

test('provider off (default): nothing is sent and the caller is told why', async () => {
  const M = load({});
  assert.strictEqual(M.enabled(), false);
  const calls = fakeFetch(okRes);
  const r = await M.sendTempPassword({ to: 'a@my.cspc.edu.ph', name: 'Ana', password: 'Secret#Aa1' });
  assert.strictEqual(r.ok, false); assert.match(r.error, /not set up/); assert.strictEqual(calls.length, 0);
});
test('brevo needs a key and a sender before it counts as set up', () => {
  assert.strictEqual(load({ MAIL_PROVIDER: 'brevo' }).enabled(), false);
  assert.strictEqual(load({ MAIL_PROVIDER: 'brevo', MAIL_API_KEY: 'k' }).enabled(), false);
  assert.strictEqual(load({ MAIL_PROVIDER: 'brevo', MAIL_API_KEY: 'k', MAIL_FROM: 'x@y.ph' }).enabled(), true);
});
test('brevo: the e-mail goes to the person with the login link, e-mail and temporary password', async () => {
  const M = load({ MAIL_PROVIDER: 'brevo', MAIL_API_KEY: 'KEY123', MAIL_FROM: 'noreply@school.ph', MAIL_FROM_NAME: 'Clearance' });
  const calls = fakeFetch(okRes);
  const r = await M.sendTempPassword({ to: 'ana@my.cspc.edu.ph', name: 'Ana', password: 'Secret#Aa1' });
  assert.strictEqual(r.ok, true); assert.strictEqual(calls.length, 1);
  const c = calls[0];
  assert.strictEqual(c.url, 'https://api.brevo.com/v3/smtp/email');
  assert.strictEqual(c.opts.headers['api-key'], 'KEY123');
  assert.deepStrictEqual(c.body.to, [{ email: 'ana@my.cspc.edu.ph', name: 'Ana' }]);
  assert.deepStrictEqual(c.body.sender, { name: 'Clearance', email: 'noreply@school.ph' });
  for (const part of [c.body.textContent, c.body.htmlContent]) { assert.ok(part.includes('Secret#Aa1')); assert.ok(part.includes('https://clearance.example.edu')); assert.ok(part.includes('ana@my.cspc.edu.ph')); }
});
test('resend uses its own address and bearer key', async () => {
  const M = load({ MAIL_PROVIDER: 'resend', MAIL_API_KEY: 'RK', MAIL_FROM: 'noreply@school.ph', MAIL_FROM_NAME: 'Clearance' });
  const calls = fakeFetch(okRes);
  assert.strictEqual((await M.sendTempPassword({ to: 'b@my.cspc.edu.ph', name: 'Ben', password: 'P#Aa1' })).ok, true);
  assert.strictEqual(calls[0].url, 'https://api.resend.com/emails');
  assert.strictEqual(calls[0].opts.headers.Authorization, 'Bearer RK');
  assert.strictEqual(calls[0].body.from, 'Clearance <noreply@school.ph>');
});
test('a refusal or a network failure is reported without leaking the password', async () => {
  const M = load({ MAIL_PROVIDER: 'brevo', MAIL_API_KEY: 'k', MAIL_FROM: 'x@y.ph' });
  fakeFetch(() => ({ ok: false, status: 401, json: async () => ({ message: 'Key not found' }) }));
  let r = await M.sendTempPassword({ to: 'a@b.ph', name: 'A', password: 'Secret#Aa1' });
  assert.strictEqual(r.ok, false); assert.match(r.error, /401/); assert.match(r.error, /Key not found/); assert.ok(!r.error.includes('Secret'));
  global.fetch = async () => { throw new TypeError('fetch failed'); };
  r = await M.sendTempPassword({ to: 'a@b.ph', name: 'A', password: 'Secret#Aa1' });
  assert.strictEqual(r.ok, false); assert.match(r.error, /Could not reach/); assert.ok(!r.error.includes('Secret'));
  global.fetch = async () => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; };
  assert.match((await M.sendTempPassword({ to: 'a@b.ph', name: 'A', password: 'x' })).error, /in time/);
});
test('names are escaped in the HTML part', () => {
  const M = load({});
  const m = M.tempPasswordMessage({ name: '<script>alert(1)</script>', email: 'a@b.ph', password: 'p<1>', reset: false });
  assert.ok(!m.html.includes('<script>')); assert.ok(m.html.includes('&lt;script&gt;'));
});
test('a reset says so in the subject', () => {
  const M = load({});
  assert.match(M.tempPasswordMessage({ name: 'A', email: 'a@b.ph', password: 'p', reset: true }).subject, /new temporary password/);
});
test('many at once: order is kept and one failure does not stop the rest', async () => {
  const M = load({ MAIL_PROVIDER: 'brevo', MAIL_API_KEY: 'k', MAIL_FROM: 'x@y.ph' });
  fakeFetch((u, o) => (JSON.parse(o.body).to[0].email === 'p3@x.ph' ? { ok: false, status: 400, json: async () => ({ message: 'bad address' }) } : okRes()));
  const items = Array.from({ length: 20 }, (_, i) => ({ to: 'p' + (i + 1) + '@x.ph', name: 'P' + i, password: 'pw' + i }));
  const rs = await M.sendTempPasswords(items, 5);
  assert.strictEqual(rs.length, 20); assert.strictEqual(rs.filter((r) => r.ok).length, 19);
  assert.strictEqual(rs[2].ok, false); assert.strictEqual(rs[0].ok, true);
});
test('console mode prints instead of sending (for trying it on your own computer)', async () => {
  const M = load({ MAIL_PROVIDER: 'console' });
  const calls = fakeFetch(okRes); const lines = []; const old = console.log; console.log = (...a) => lines.push(a.join(' '));
  try { assert.strictEqual((await M.sendTempPassword({ to: 'a@b.ph', name: 'A', password: 'Secret#Aa1' })).ok, true); } finally { console.log = old; }
  assert.strictEqual(calls.length, 0); assert.ok(lines.join('').includes('a@b.ph'));
});
