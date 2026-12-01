const test = require('node:test');
const assert = require('node:assert');
const { nextStep } = require('../lib/guidance');

const rows = [{ id: 1, label: 'Guidance', status: 'cleared' }, { id: 2, label: 'Library', status: 'pending' }, { id: 3, label: 'Registrar', status: 'pending' }];

test('next step priority: complete > cancelled > on hold > unpaid fee > payment being verified > waiting', () => {
  assert.match(nextStep({ request: { id: 4, status: 'completed' } }).title, /complete/);
  assert.strictEqual(nextStep({ request: { id: 4, status: 'completed' } }).action.href, '/forms/4');
  assert.match(nextStep({ request: { status: 'cancelled' } }).title, /cancelled/);
  const hold = nextStep({ request: { status: 'in_progress' }, rows, issues: [{ approval_id: 2, status: 'open', description: 'Unpaid lab fee.' }], charges: [{ id: 1, status: 'unpaid', amount_cents: 100, office_name: 'X' }] });
  assert.strictEqual(hold.tone, 'bad'); assert.match(hold.title, /Library put your clearance On Hold/);
  const pay = nextStep({ request: { status: 'in_progress' }, rows, charges: [{ id: 7, status: 'unpaid', amount_cents: 15000, office_name: 'PTA' }, { id: 8, status: 'unpaid', amount_cents: 5000, office_name: 'Registrar' }] });
  assert.strictEqual(pay.tone, 'warn'); assert.match(pay.title, /Pay ₱150\.00 to PTA/); assert.match(pay.text, /2 fees \(₱200\.00/); assert.strictEqual(pay.action.href, '/student/charges/7/pay');
  assert.match(nextStep({ request: { status: 'in_progress' }, rows, charges: [{ status: 'pending', office_name: 'Alumni Treasurer' }] }).title, /Alumni Treasurer to verify/);
  const wait = nextStep({ request: { status: 'in_progress' }, rows });
  assert.match(wait.title, /Waiting for 2 signatures/); assert.match(wait.text, /Library, Registrar/); assert.strictEqual(wait.action, null);
  assert.match(nextStep({ request: { status: 'in_progress' }, rows: [{ label: 'A', status: 'cleared' }] }).title, /Almost there/);
});
