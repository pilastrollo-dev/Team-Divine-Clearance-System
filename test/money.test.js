const test = require('node:test');
const assert = require('node:assert');
const { pesos, parsePesos, toPesosInput } = require('../lib/money');
const R = require('../lib/rules');

test('money: integer centavos, formatting and parsing', () => {
  assert.strictEqual(pesos(15000), '₱150.00'); assert.strictEqual(pesos(125050), '₱1,250.50');
  assert.deepStrictEqual(parsePesos('150'), { ok: true, cents: 15000 });
  assert.deepStrictEqual(parsePesos('1,250.5'), { ok: true, cents: 125050 });
  assert.deepStrictEqual(parsePesos('₱99.05'), { ok: true, cents: 9905 });
  for (const bad of ['', '0', '0.00', '-5', 'abc', '1.234', '12345678', '1e3']) assert.strictEqual(parsePesos(bad).ok, false, bad);
  assert.strictEqual(toPesosInput(15050), '150.50');
});

test('an office cannot clear while its fee is unpaid or unverified; paid or waived fees unblock it', () => {
  const mk = (extra) => [{ id: 1, office_code: 'ALUM', office_name: 'Alumni Treasurer', stage: 1, status: 'pending', ...extra }];
  assert.match(R.evaluateAction(mk({ unpaid_cents: 10000 }), [], 1, 'clear'), /Payment needed: ₱100\.00/);
  assert.strictEqual(R.evaluateAction(mk({ unpaid_cents: 0 }), [], 1, 'clear'), null);
  assert.strictEqual(R.evaluateAction(mk({ unpaid_cents: 10000 }), [], 1, 'hold', 'missing receipt'), null);   // placing On Hold is still allowed
  assert.ok(R.paymentReason({ office_code: 'REG', office_name: 'Registrar', unpaid_cents: '5000' }));
});
