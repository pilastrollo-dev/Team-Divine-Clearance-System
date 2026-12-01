// Runs the REAL paymentService against in-memory fakes of the models (no MySQL needed).
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const fake = (rel, exports) => { const p = require.resolve(path.join('..', rel)); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
let charges, payments, notes, audits, cashierOpen = false;
const student = { id: 1, given_name: 'Pia', family_name: 'Lastrollo' };
const reg = { id: 9, role: 'staff', office_code: 'REG', given_name: 'R', family_name: 'G' };

fake('models/notifications.js', { add: async (u, t, b) => { notes.push({ u, t, b }); }, addMany: async (us, t, b) => { for (const u of new Set(us)) notes.push({ u, t, b }); } });
fake('models/audit.js', { write: async (e) => { audits.push(e.action); } });
fake('models/users.js', { recipientsFor: async (a) => (a.office_code === 'ALUM' ? [201] : a.office_code === 'ACCT' ? [301] : [200]), findById: async () => ({ id: 1, given_name: 'Pia', family_name: 'Lastrollo', student_no: '2022-0001', college: 'CCS' }) });
fake('models/settings.js', { get: async () => ({ dueHours: 48, qrValidDays: 90 }) });
fake('models/payments.js', {
  scope: (u) => (u && u.role === 'staff' && u.office_code && u.office_code !== 'DEPT' ? { sql: '', params: [] } : null),
  chargeOwned: async (id, sid) => { const c = charges.find((x) => x.id === id && x.student_id === sid); return c && { cashier_open: cashierOpen ? 1 : 0, ...c, office_name: c.office_code, reference_no: 'CLR-1', student_college: 'CCS', given_name: 'Pia', family_name: 'Lastrollo' }; },
  walletsFor: async (office) => (office === 'NOWALLET' ? [] : [{ method: 'gcash' }, { method: 'landbank' }]),
  submitPayment: async ({ chargeId, studentId, method, walletRef }) => {
    const c = charges.find((x) => x.id === chargeId);
    if (c.status !== 'unpaid') return { error: 'state' };
    if (payments.some((p) => p.method === method && p.wallet_ref === walletRef)) return { error: 'duplicate' };
    payments.push({ id: payments.length + 1, charge_id: chargeId, method, wallet_ref: walletRef, status: 'awaiting', student_id: studentId });
    c.status = 'pending'; return { ok: true, paymentId: payments.length };
  },
  decidePayment: async ({ paymentId, confirm, reason }) => {
    const p = payments.find((x) => x.id === paymentId); if (!p) return { notFound: true };
    if (p.status !== 'awaiting') return { error: 'This payment was already decided.' };
    const c = charges.find((x) => x.id === p.charge_id);
    p.status = confirm ? 'paid' : 'rejected'; c.status = confirm ? 'paid' : 'unpaid';
    const cashier = c.office_code === 'CASH';
    return { ok: true, receipt: confirm ? 'OR-2026-000001' : null, studentId: 1, requestId: 5, cashier, reference: 'CLR-1', advance: confirm && cashier ? { newlyEligible: [{ id: 77, office_code: 'ACCT' }] } : null };
  },
  waiveCharge: async ({ chargeId }) => {
    const c = charges.find((x) => x.id === chargeId); if (!c) return { notFound: true };
    if (c.status !== 'unpaid') return { error: 'This fee is already ' + c.status + '.' };
    c.status = 'waived'; return { ok: true, charge: { student_id: 1, request_id: 5, description: 'Fee', amount_cents: c.amount_cents } };
  },
});
const Pay = require('../services/paymentService');

function reset() {
  cashierOpen = false; notes = []; audits = []; payments = [];
  charges = [{ id: 1, student_id: 1, request_id: 5, office_code: 'ALUM', description: 'Alumni fee', amount_cents: 10000, status: 'unpaid', request_status: 'in_progress' },
    { id: 2, student_id: 1, request_id: 5, office_code: 'NOWALLET', description: 'Odd fee', amount_cents: 5000, status: 'unpaid', request_status: 'in_progress' },
    { id: 3, student_id: 7, request_id: 6, office_code: 'REG', description: 'Other student', amount_cents: 5000, status: 'unpaid', request_status: 'in_progress' }];
}

test('student reports a payment: office is told to verify, student is told it was sent; the fee waits as pending', async () => {
  reset();
  const r = await Pay.submit({ student, chargeId: 1, method: 'gcash', walletRef: ' ab 123 456 ' });
  assert.ok(r.ok);
  assert.strictEqual(payments[0].wallet_ref, 'AB123456');            // normalised
  assert.strictEqual(charges[0].status, 'pending');
  assert.ok(notes.some((n) => n.u === 201 && n.t === 'Payment to verify' && /₱100\.00/.test(n.b)));
  assert.ok(notes.some((n) => n.u === 1 && n.t === 'Payment sent for verification'));
  assert.ok(audits.includes('payment_submitted'));
});

test('submission is refused for bad input, another student\'s fee, a fee already pending, a missing wallet and a reused reference', async () => {
  reset();
  let r = await Pay.submit({ student, chargeId: 1, method: 'cash', walletRef: 'x' });
  assert.ok(r.errors.method && r.errors.wallet_ref);
  assert.ok((await Pay.submit({ student, chargeId: 3, method: 'gcash', walletRef: 'ABC12345' })).notFound);   // not theirs
  assert.ok(Pay.METHODS.includes('landbank'));
  r = await Pay.submit({ student, chargeId: 2, method: 'gcash', walletRef: 'ABC12345' });
  assert.ok(r.errors.method);                                                                                // office has no e-wallet set up
  assert.ok((await Pay.submit({ student, chargeId: 1, method: 'gcash', walletRef: 'ABC12345' })).ok);
  r = await Pay.submit({ student, chargeId: 1, method: 'gcash', walletRef: 'ZZZ99999' });
  assert.match(r.errors._form, /waiting for the office/);
  charges[0].status = 'unpaid';
  r = await Pay.submit({ student, chargeId: 1, method: 'gcash', walletRef: 'abc12345' });
  assert.match(r.errors.wallet_ref, /already submitted/);                                                    // same receipt cannot be reused
});

test('office confirms: student gets the receipt; rejecting needs a reason and puts the fee back to unpaid', async () => {
  reset(); await Pay.submit({ student, chargeId: 1, method: 'gcash', walletRef: 'REF000111' });
  let r = await Pay.decide({ user: reg, paymentId: 1, confirm: false, reason: '' });
  assert.ok(r.errors.reason);
  r = await Pay.decide({ user: reg, paymentId: 1, confirm: false, reason: 'Not found in our wallet' });
  assert.ok(r.ok); assert.strictEqual(charges[0].status, 'unpaid');
  assert.ok(notes.some((n) => n.u === 1 && n.t === 'Payment not accepted' && /Not found in our wallet/.test(n.b)));
  await Pay.submit({ student, chargeId: 1, method: 'landbank', walletRef: 'REF000222' });
  r = await Pay.decide({ user: reg, paymentId: 2, confirm: true });
  assert.ok(r.ok); assert.strictEqual(charges[0].status, 'paid');
  assert.ok(notes.some((n) => n.t === 'Payment confirmed' && /OR-2026-000001/.test(n.b)));
  assert.match((await Pay.decide({ user: reg, paymentId: 2, confirm: true })).errors._form, /already decided/);
});

test('only office staff can verify or waive: students, instructors, admins and department heads cannot', async () => {
  reset(); await Pay.submit({ student, chargeId: 1, method: 'gcash', walletRef: 'REF000333' });
  for (const u of [student, { id: 2, role: 'instructor' }, { id: 3, role: 'admin' }, { id: 4, role: 'staff', office_code: 'DEPT' }]) {
    assert.ok((await Pay.decide({ user: u, paymentId: 1, confirm: true })).forbidden, 'decide as ' + (u.role || 'student'));
    assert.ok((await Pay.waive({ user: u, chargeId: 1, reason: 'a good reason' })).forbidden);
  }
  assert.strictEqual(charges[0].status, 'pending');
});

test('waiving needs a reason and only works on an unpaid fee', async () => {
  reset();
  assert.ok((await Pay.waive({ user: reg, chargeId: 1, reason: 'no' })).errors.waive_reason);
  assert.ok((await Pay.waive({ user: reg, chargeId: 1, reason: 'Scholar of the college' })).ok);
  assert.ok(notes.some((n) => n.t === 'Fee waived'));
  assert.match((await Pay.waive({ user: reg, chargeId: 1, reason: 'Scholar again' })).errors.waive_reason, /already waived/);
});

test('Cashier first: other fees (PTA, Alumni) cannot be paid until the Cashier receipt is issued', async () => {
  reset(); cashierOpen = true;
  let r = await Pay.submit({ student, chargeId: 1, method: 'gcash', walletRef: 'AB123456' });
  assert.strictEqual(r.ok, false); assert.match(r.errors._form, /Cashier first/);
  assert.strictEqual(payments.length, 0);
  charges.push({ id: 9, student_id: 1, request_id: 5, office_code: 'CASH', description: 'Clearance fee (Cashier)', amount_cents: 10000, status: 'unpaid', request_status: 'in_progress' });
  r = await Pay.submit({ student, chargeId: 9, method: 'gcash', walletRef: 'CASH0001' });
  assert.ok(r.ok);                                                   // the Cashier itself can always be paid
  cashierOpen = false;
  r = await Pay.submit({ student, chargeId: 1, method: 'landbank', walletRef: 'MAYA0001' });
  assert.ok(r.ok);                                                   // after the receipt, Alumni can be paid
});

test('verified Cashier payment issues the receipt and tells the next offices they can sign; no signature is involved', async () => {
  reset();
  charges.push({ id: 9, student_id: 1, request_id: 5, office_code: 'CASH', description: 'Clearance fee (Cashier)', amount_cents: 10000, status: 'unpaid', request_status: 'in_progress' });
  await Pay.submit({ student, chargeId: 9, method: 'gcash', walletRef: 'CASH0001' });
  notes = [];
  const cashier = { id: 8, role: 'staff', office_code: 'CASH', given_name: 'C', family_name: 'S' };
  const r = await Pay.decide({ user: cashier, paymentId: 1, confirm: true, reason: '', ip: '' });
  assert.ok(r.ok);
  assert.ok(notes.some((n) => n.u === 1 && n.t === 'Cashier receipt issued' && /OR-2026-000001/.test(n.b)));
  assert.ok(notes.some((n) => n.u === 301 && n.t === 'Ready for your signature'));
});
