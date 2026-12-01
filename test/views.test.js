// Renders every view with realistic data (including error states) and checks key UI behaviours.
// Uses the real `ejs` package when installed (npm install); otherwise a tiny compatible renderer, so it also runs offline.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
let render;
try { const ejs = require('ejs'); render = (f, d) => ejs.render(fs.readFileSync(f, 'utf8'), d, { filename: f }); } catch (e) { render = require('./helpers/miniEjs').render; }
const V = path.join(__dirname, '..', 'views') + '/';

const d0 = new Date('2026-10-21T08:00:00Z'), later = new Date('2026-10-23T08:00:00Z');
const R = require('../lib/rules');
const base = { pesos: (c) => '₱' + (c / 100).toFixed(2), user: { id: 1, role: 'admin', given_name: 'A', family_name: 'B', office_code: null }, csrf: 'tok', flash: null, term: '1st Sem SY 2026–2027', unread: 2, fmt: (d) => (d ? 'D' : '—'), errors: {}, old: {}, clearDraft: '' };
const ap = (o) => ({ id: 1, request_id: 1, office_code: 'ACCT', stage: 1, status: 'pending', eligible_at: d0, due_at: later, label: 'Accounting', ...o });
const rows = [ap({}), ap({ id: 2, status: 'on_hold', remarks: 'Unpaid', label: 'Guidance' }), ap({ id: 3, stage: 2, status: 'pending', eligible_at: null, due_at: null, label: 'Registrar' }), ap({ id: 4, stage: 3, status: 'cleared', acted_at: d0, label: 'Dean' })].map((a) => ({ ...a, overdue: true, blocked: 'blocked msg' }));
const issues = [{ approval_id: 2, status: 'open', description: 'Unpaid', kind: 'financial', office_code: 'GUID', raised_at: d0 }];
const req = { id: 1, reference_no: 'CLR-1', purpose: 'Graduation', purpose_other: null, status: 'in_progress', created_at: d0, deadline_at: later, completed_at: null, semester: '1st Sem', academic_year: '2026-2027' };
const prog = { id: 1, code: 'BSIT', name: 'BSIT', college: 'CCS' }, sec = { id: 1, program_id: 1, year_level: 2, label: 'BSIT 2C', name: 'C' };
const stats = { totals: { total: 3, in_progress: 1, completed: 1, pending: 1, on_hold: 1, awaiting_registrar: 0, awaiting_dean: 0, overdue: 1, avg_hours: 50 }, openIssues: 1, byPurpose: [{ k: 'Graduation', n: 2 }], byTerm: [{ k: 'x', n: 1 }], byGroup: [{ k: 'g', n: 1 }], bySigner: [{ k: 'Acct', pending: 1, on_hold: 0, cleared: 2, avg_hours: 3 }], byInstructor: [{ k: 'Noel', pending: 1, on_hold: 0, cleared: 0 }] };
const staffRow = { ...ap({}), given_name: 'Pia', family_name: 'L', student_no: '1', section_label: 'BSIT 2C', purpose: 'Graduation', reference_no: 'CLR-1', submitted_at: d0, overdue: true, student_college: 'CCS', request_status: 'in_progress', year_level: 2 };
const person = { id: 5, given_name: 'Pia', family_name: 'L', section_id: 1, section_label: 'BSIT 2C', email: 'p@my.cspc.edu.ph', email_status: 'unverified' };
const sub = [{ id: 1, code: 'CCIT 106', title: 'T' }]; const en = [{ id: 1, subject_code: 'CCIT 106', title: 'T', section_label: 'BSIT 2C', instructors: 'Noel', subject_id: 1 }];
const cert = { id: 1, token: 'a'.repeat(32), issued_at: d0, expires_at: later, revoked_at: null, used_at: null, reference_no: 'CLR-1', purpose: 'Graduation', semester: '1st Sem', academic_year: '2026-2027', given_name: 'Pia', family_name: 'L', student_no: '1', college: 'CCS' };
const userForm = { mode: 'new', title: 'x', suggestions: ['a@my.cspc.edu.ph'], userId: 0, target: null, roles: ['student', 'instructor', 'staff', 'admin'], programs: [prog], sections: [sec], offices: [{ code: 'ACCT', name: 'Acct' }] };
const cases = [
  ['login', { errors: ['bad'], old: { email: 'x' } }],
  ['home', {}],
  ['error', { heading: 'h', message: 'm' }],
  ['notifications', { items: [{ id: 1, title: 't', body: 'b', is_read: 0, created_at: d0, reference_no: 'CLR-1' }] }],
  ['account/password', { errors: { current: 'x', password: 'y', password2: 'z' }, user: { ...base.user, must_change: true } }],
  ['student/dashboard', { user: { ...base.user, role: 'student' }, profile: { given_name: 'P', family_name: 'L', student_no: '1', program_code: 'BSIT', year_level: 2, section_label: 'BSIT 2C', college: 'CCS', email: 'e', email_status: 'verified' }, list: [{ id: 1, reference_no: 'CLR-1', created_at: d0, purpose: 'G', semester: '1st', academic_year: '2026', done: 1, total: 4, deadline_at: d0, status: 'in_progress' }], enrollments: en, openId: 1, next: { tone: 'ok', title: 'Your clearance is complete', text: 'x', action: null } }],
  ['student/dashboard', { user: { ...base.user, role: 'student' }, profile: { given_name: 'P', family_name: 'L', email: 'e', email_status: 'unverified' }, list: [], enrollments: [], openId: null, next: null }],
  ['student/new', { errors: { _form: 'f', purpose_id: 'p', purpose_other: 'o' }, old: { purpose_id: '1', purpose_other: 'x' }, purposes: [{ id: 1, name: 'Graduation', instructor_stage: 1 }], byPurpose: { 1: [{ name: 'Acct', stage: 1 }] }, enrollments: en }],
  ['student/detail', { request: req, rows, issues, progress: R.progress(rows), cert: cert, certStatus: 'valid', qr: 'data:x', verifyUrl: 'http://x', requestOverdue: true, next: { tone: 'warn', title: 'Pay ₱100.00 to Alumni', text: 'Pay by GCash.', action: { label: 'Pay now', href: '/student/charges/1/pay' } }, charges: [{ id: 1, description: 'Alumni fee', office_name: 'Alumni Treasurer', amount_cents: 10000, status: 'unpaid' }, { id: 2, description: 'PTA', office_name: 'PTA', amount_cents: 15000, status: 'pending', payment_id: 9, pay_status: 'awaiting' }, { id: 3, description: 'Documentary fee', office_name: 'Registrar', amount_cents: 5000, status: 'paid', receipt_no: 'R-1', payment_id: 3, pay_status: 'paid' }, { id: 4, description: 'Library', office_name: 'Library', amount_cents: 2000, status: 'waived', waive_reason: 'scholar' }, { id: 5, description: 'Lab', office_name: 'Lab', amount_cents: 2000, status: 'unpaid', pay_status: 'rejected', reject_reason: 'wrong ref' }] }],
  ['staff/inbox', { rows: [staffRow], f: { view: 'action', q: '', subject_id: 0, section_id: 0 }, assignments: [{ subject_code: 'C', title: 't', section_label: 's', year_level: 2, students: 3 }], subjects: [{ id: 1, label: 'C' }], sections: [{ id: 1, label: 's' }], isDept: false }],
  ['staff/students', { students: [{ given_name: 'P', family_name: 'L', student_no: '1', subject_code: 'C', section_label: 's', clearance_status: 'in_progress', my_status: 'pending' }], f: { q: '', subject_id: 0, section_id: 0 }, subjects: [], sections: [] }],
  ['staff/detail', { a: staffRow, all: rows, issues, errors: { password: 'wrong', remarks: 'r' }, old: { action: 'clear', remarks: 'r', kind: 'general' }, overdue: true, blocked: 'blocked', readOnly: false, laterSigned: false, hasSignature: false, canWaive: true, payReason: 'Payment needed: ₱100.00', charges: [{ id: 1, description: 'Alumni fee', office_name: 'Alumni Treasurer', amount_cents: 10000, status: 'unpaid' }, { id: 2, description: 'PTA', office_name: 'PTA', amount_cents: 15000, status: 'pending', payment_id: 9, pay_status: 'awaiting' }, { id: 3, description: 'Documentary fee', office_name: 'Registrar', amount_cents: 5000, status: 'paid', receipt_no: 'R-1', payment_id: 3, pay_status: 'paid' }, { id: 4, description: 'Library', office_name: 'Library', amount_cents: 2000, status: 'waived', waive_reason: 'scholar' }, { id: 5, description: 'Lab', office_name: 'Lab', amount_cents: 2000, status: 'unpaid', pay_status: 'rejected', reject_reason: 'wrong ref' }] }],
  ['staff/detail', { a: { ...staffRow, status: 'cleared' }, all: rows, issues: [], errors: {}, old: { action: '', remarks: '', kind: 'general' }, overdue: false, blocked: null, readOnly: true, laterSigned: true, hasSignature: true, canWaive: false, payReason: null, charges: [] }],
  ['admin/dashboard', { counts: { student: 2 }, stats, overdue: [{ ...staffRow, hours: 5 }], settings: { dueHours: 48, dueSoonHours: 24, remindEveryHours: 24, escalateAfterHours: 24, escalateToDeptHead: 1 }, checklist: [{ done: true, label: 'Set the current term', href: '/admin/academics' }, { done: false, label: 'Import student accounts', href: '/admin/import?kind=students' }] }],
  ['admin/users', { users: [{ id: 2, given_name: 'A', family_name: 'B', email: 'e', email_status: 'verified', role: 'student', office_code: null, student_no: '1', section_label: 'BSIT 2C', subjects: ['CCIT 106 · Apps', 'IT 201'], department: 'CCS', is_active: 1, is_sample: 1 }, { id: 3, given_name: 'N', family_name: 'P', email: 'n', email_status: 'verified', role: 'instructor', office_code: null, employee_id: 'EMP-1', department: 'CCS', handledSections: 'BSIT 2C', subjects: ['CCIT 106 (BSIT 2C)'], is_active: 1, is_sample: 0 }], q: '', role: '', roles: ['student'] }],
  ['admin/user_form', { ...userForm, errors: { email: 'dup', password: 'weak', password2: 'mismatch', student_no: 'x' }, old: { role: 'student', given_name: 'Pia', family_name: 'L', email: 'pilastrollo@my.cspc.edu.ph', student_no: '1', temp_password: '' } }],
  ['admin/user_form', { ...userForm, mode: 'edit', userId: 9, target: { email_status: 'verified' }, errors: {}, suggestions: [], old: { role: 'instructor', given_name: 'N' } }],
  ['admin/user_created', { created: { id: 3, role: 'student', office_code: null, given_name: 'P', family_name: 'L', email: 'e' }, tempPassword: 'abc#Aa1' }],
  ['admin/enrollment', { person, currentTerm: { label: 'T' }, items: en }],
  ['admin/enrollment', { person, currentTerm: null, items: [] }],
  ['admin/academics', { terms: [{ id: 1, label: 'T', is_current: 1 }, { id: 2, label: 'U', is_current: 0 }], programs: [prog], sections: [sec], form: 'term', errors: { academic_year: 'bad' }, old: { academic_year: 'x' } }],
  ['admin/academics', { terms: [], programs: [], sections: [], form: '', errors: {}, old: {} }],
  ['admin/purposes', { purposes: [{ id: 1, name: 'Graduation', is_active: 1, requires_explanation: 0, instructor_stage: 1, deadline_days: 30, stages: { ACCT: 1 } }], offices: [{ code: 'ACCT', name: 'Acct', is_active: 1 }], errPurpose: 1, errors: { name: 'n', signatories: 's' }, newErr: null }],
  ['admin/settings', { fields: [['due_hours', 'Hours', 1, 720]], errors: { due_hours: 'bad' }, old: { due_hours: 'x', escalate_to_dept_head: '1' } }],
  ['admin/clearances', { rows: [{ id: 1, reference_no: 'CLR-1', created_at: d0, given_name: 'P', family_name: 'L', student_no: '1', purpose: 'G', done: 1, total: 2, open_issues: 1, status: 'completed', certStatus: 'valid', cert }] }],
  ['admin/revoke', { cert, errors: { reason: 'r', password: 'p' }, old: { reason: 'x' } }],
  ['admin/audit', { rows: [{ created_at: d0, actor_label: 'a', action: 'x', reference_no: 'CLR-1', details: 'd' }], q: '', requestNo: '' }],
  ['reports', { stats, rows: [{ reference_no: 'CLR-1', created_at: d0, given_name: 'P', family_name: 'L', student_no: '1', purpose: 'G', program: 'BSIT', year_level: 2, section: 'C', done: 1, total: 2, open_issues: 0, status: 'completed' }], terms: [{ id: 1, label: 'T' }], purposes: [{ id: 1, name: 'G' }], programs: [prog], sections: [sec], offices: [{ code: 'ACCT', name: 'A' }], f: { from: '', to: '', term_id: '', purpose_id: '', program_id: '', section_id: '', office: '', status: '' }, qs: '' }],
  ['form', { request: { ...req, status: 'completed', completed_at: d0 }, rows, issues, student: { given_name: 'P', middle_name: 'J', family_name: 'L', student_no: '1', program: 'BSIT', year_level: 2, section_label: 'BSIT 2C' }, signatures: { 4: { given_name: 'R', family_name: 'O', signed_at: d0, signature_hash: 'a'.repeat(64) } }, charges: [{ id: 1, description: 'Alumni fee', office_name: 'Alumni Treasurer', amount_cents: 10000, status: 'unpaid' }, { id: 2, description: 'PTA', office_name: 'PTA', amount_cents: 15000, status: 'pending', payment_id: 9, pay_status: 'awaiting' }, { id: 3, description: 'Documentary fee', office_name: 'Registrar', amount_cents: 5000, status: 'paid', receipt_no: 'R-1', payment_id: 3, pay_status: 'paid' }, { id: 4, description: 'Library', office_name: 'Library', amount_cents: 2000, status: 'waived', waive_reason: 'scholar' }, { id: 5, description: 'Lab', office_name: 'Lab', amount_cents: 2000, status: 'unpaid', pay_status: 'rejected', reject_reason: 'wrong ref' }], cert, certStatus: 'revoked', qr: 'data:x', verifyUrl: 'http://x' }],
  ['admin/import', { kinds: { students: { label: 'Student accounts' }, instructors: { label: 'Instructor accounts' }, staff: { label: 'Office staff accounts' } }, kind: 'students', preview: false, college: '', colleges: ['CCS'], defaults: { program: '', department: '', section: '' }, text: 'a,b', results: null, summary: null, info: '', error: 'oops', errors: {} }],
  ['admin/import', { kinds: { students: { label: 'Student accounts' }, instructors: { label: 'Instructor accounts' }, staff: { label: 'Office staff accounts' } }, kind: 'students', preview: false, college: '', colleges: ['CCS'], defaults: { program: '', department: '', section: '' }, text: 'a,b,c', info: 'Read 2 lines', error: '', errors: {}, summary: { ok: 1, skip: 1, error: 1 },
    results: [{ line: 2, cells: ['a', 'b', 'c'], status: 'ok', message: 'Will be added.' }, { line: 3, cells: ['a'], status: 'skip', message: 'Already' }, { line: 4, cells: ['x'], status: 'error', message: 'Unknown <b>subject</b>' }] }],
  ['admin/import', { kinds: { students: { label: 'Student accounts' }, instructors: { label: 'Instructor accounts' }, staff: { label: 'Office staff accounts' } }, kind: 'students', preview: true, college: '', colleges: ['CCS'], defaults: { program: 'BSIT', department: 'CCS', section: '2C' }, text: 'x', info: 'Read 3 line(s)', error: '', errors: {},
    summary: { ok: 2, skip: 0, error: 0 }, results: [{ line: 2, cells: ['Carl Anthony', 'Acbang', '2412168', 'caacbang@my.cspc.edu.ph', 'BSIT', 'CCS', '2C'], status: 'ok', message: 'Will be added.' }, { line: 3, cells: ['Yvonne Erica', 'Jacob', '2412852', 'ybjacob@my.cspc.edu.ph', 'BSIT', 'CCS', '2C'], status: 'ok', message: 'Will be added. Note: the usual rule would give yvjacob@my.cspc.edu.ph.' }] }],
  ['admin/import_done', { kind: 'students', noun: 'student', idLabel: 'Student no.', info: 'Read 3 line(s)', created: [{ given_name: 'Carl Anthony', family_name: 'Acbang', student_no: '2412168', email: 'caacbang@my.cspc.edu.ph', password: 'abc#Aa1', note: 'Note: the usual rule would give x@y.' }], newPrograms: 1, newSections: 2, enrolled: 6, noTerm: false, problems: [{ line: 4, cells: ['x'], status: 'error', message: 'bad' }] }],
  ['admin/import_done', { kind: 'staff', noun: 'office staff', idLabel: 'Employee ID', info: '', created: [{ given_name: 'Lia', family_name: 'Cruz', employee_id: 'EMP-1', office_code: 'SC', email: 'liacruz@my.cspc.edu.ph', password: 'zzz#Aa1' }], newPrograms: 0, newSections: 0, problems: [] }],
  ['account/signature', { current: null, error: '', user: { ...base.user, role: 'instructor' } }],
  ['account/signature', { current: 'data:image/png;base64,iVBORw0KGgo=', error: 'bad', user: { ...base.user, role: 'staff' } }],
  ['student/detail', { request: req, rows, issues: [], progress: R.progress(rows), cert: null, certStatus: null, qr: null, verifyUrl: null, requestOverdue: false, next: { tone: 'info', title: 'Waiting for 2 signatures', text: 'x', action: null }, charges: [] }],
  ['student/pay', { c: { id: 1, request_id: 1, reference_no: 'CLR-1', description: 'Alumni fee', office_name: 'Alumni Treasurer', amount_cents: 10000, status: 'unpaid' }, wallets: [{ method: 'gcash', account_name: 'SAMPLE', account_number: '0917', instructions: 'x', qr_image: 'data:image/png;base64,iVBORw0KGgo=' }, { method: 'landbank', account_name: 'S', account_number: '0918', instructions: '', qr_image: null }], errors: { wallet_ref: 'bad', _form: 'f', method: 'm' }, old: { method: 'gcash', wallet_ref: 'AB' }, payCode: 'CLR-1-C1' }],
  ['student/pay', { c: { id: 1, request_id: 1, reference_no: 'CLR-1', description: 'PTA', office_name: 'PTA', amount_cents: 15000, status: 'pending' }, wallets: [], errors: {}, old: {}, payCode: 'CLR-1-C1' }],
  ['student/pay', { c: { id: 1, request_id: 1, reference_no: 'CLR-1', description: 'PTA', office_name: 'PTA', amount_cents: 15000, status: 'unpaid' }, wallets: [], errors: {}, old: {}, payCode: 'CLR-1-C1' }],
  ['staff/payments', { rows: [{ id: 7, amount_cents: 10000, description: 'Alumni fee', family_name: 'L', given_name: 'P', method: 'gcash', reference_no: 'CLR-1', status: 'awaiting', student_no: '1', submitted_at: d0, wallet_ref: 'ABC123' }], view: 'awaiting' }],
  ['staff/payment', { p: { id: 7, amount_cents: 10000, description: 'Alumni fee', family_name: 'L', given_name: 'P', method: 'gcash', receipt_no: null, reference_no: 'CLR-1', reject_reason: null, status: 'awaiting', student_no: '1', submitted_at: d0, wallet_ref: 'ABC123' }, wallets: [{ method: 'gcash', account_name: 'S', account_number: '0917' }], errors: { reason: 'r', _form: 'f' }, old: { reason: 'x' } }],
  ['staff/payment', { p: { id: 7, amount_cents: 10000, description: 'Alumni fee', family_name: 'L', given_name: 'P', method: 'landbank', receipt_no: 'OR-1', reference_no: 'CLR-1', reject_reason: null, status: 'paid', student_no: '1', submitted_at: d0, wallet_ref: 'ABC123' }, wallets: [], errors: {}, old: {} }],
  ['receipt', { p: { amount_cents: 10000, description: 'Alumni fee', family_name: 'L', given_name: 'P', method: 'gcash', office_name: 'Alumni Treasurer', receipt_no: 'OR-1', reference_no: 'CLR-1', student_no: '1', verified_at: d0, wallet_ref: 'ABC123' } }],
  ['admin/fees', { fees: [{ id: 1, name: 'Alumni fee', amount: '100.00', is_active: 1, is_sample: 1, office_name: 'Alumni Treasurer' }], wallets: [{ id: 1, method: 'gcash', office_name: 'Alumni Treasurer', account_name: 'S', account_number: '0917', has_qr: 0, instructions: 'x', is_active: 1 }], offices: [{ code: 'ALUM', name: 'Alumni Treasurer' }], form: 'fee-1', errors: { amount: 'bad' }, old: { name: 'Alumni', amount: 'x' } }],
  ['admin/fees', { fees: [], wallets: [], offices: [{ code: 'ALUM', name: 'Alumni Treasurer' }], form: 'wallet', errors: { account_number: 'bad', qr_image: 'big' }, old: { account_number: 'x' } }],
  ['admin/payments', { overview: [{ office_name: 'Alumni Treasurer', awaiting: 1, collected: 10000, rejected: 0, unpaid: 5000 }], awaiting: 1, history: [{ amount_cents: 10000, description: 'Alumni fee', family_name: 'L', given_name: 'P', office_name: 'Alumni', receipt_no: 'R-1', status: 'paid', submitted_at: d0 }] }],
  ['verify', { status: 'valid', cert: { ...cert, used_by_given: null }, canUse: true }],
  ['verify', { status: 'invalid', cert: null, canUse: false }],
];

const html = (name, i = 0) => { const c = cases.filter((x) => x[0] === name)[i]; return render(V + name + '.ejs', { ...base, title: name, ...c[1] }); };

test('every view renders without errors and without leaking "undefined"', () => {
  const seen = {};
  for (const [n, d] of cases) {
    const i = (seen[n] = (seen[n] || 0)); seen[n]++;
    const out = render(V + n + '.ejs', { ...base, title: n, ...d });
    assert.ok(out.length > 200, n + ' rendered too little');
    assert.ok(!/undefined|\[object Object\]/.test(out), n + '[' + i + '] leaked undefined');
  }
});

test('admin form after an error keeps typed values, highlights fields, never refills passwords', () => {
  const uf = html('admin/user_form');
  assert.match(uf, /id="given_name" name="given_name" type="text" value="Pia"/);
  assert.match(uf, /value="pilastrollo@my.cspc.edu.ph"/);
  assert.match(uf, /name="student_no" type="text" value="1"/);
  assert.ok(!/type="password"[^>]*value="[^"]+"/.test(uf));
  assert.match(uf, /id="password2-err"[^>]*>[^<]*mismatch/);
  assert.match(uf, /aria-invalid="true"/);
  assert.match(uf, /class="invalid"/);
  assert.match(uf, /data-suggest="a@my.cspc.edu.ph"/);
  assert.match(uf, /data-pw-check/);
  assert.match(uf, /data-toggle-pw="password"/);
});

test('signatory screen blocks clearing when earlier stages are open, and locks after a later signature', () => {
  const sd = html('staff/detail');
  assert.match(sd, /blocked/);
  assert.match(sd, /value="clear"[^>]*disabled/);
  assert.ok(!/name="password"[^>]*value=/.test(sd));
  assert.ok(!/<form method="POST" action="\/staff/.test(html('staff/detail', 1)));
});

test('student page shows the compliance issue, locked later stages and the QR panel', () => {
  const st = html('student/detail');
  assert.match(st, /What you need to resolve/);
  assert.match(st, /Not started: waiting for earlier stages/);
  assert.match(st, /QR verification/);
});

test('printable form and verify page', () => {
  const fm = html('form');
  assert.match(fm, /REVOKED/); assert.match(fm, /aaaaaaaaaa/); assert.match(fm, /QR verification code/);
  const vf = html('verify', 0);
  assert.match(vf, /VALID/); assert.match(vf, /mark as used/i);
  assert.match(html('verify', 1), /NOT FOUND/);
});

test('user-supplied text is HTML-escaped (no XSS)', () => {
  const out = render(V + 'admin/audit.ejs', { ...base, title: 't', rows: [{ created_at: new Date(), actor_label: '<script>alert(1)</script>', action: 'x', details: '"><img src=x onerror=1>' }], q: '', requestNo: '' });
  assert.ok(!/<script>alert/.test(out));
  assert.ok(!/<img src=x/.test(out));
});

test('bulk import preview shows each status and escapes row text', () => {
  const out = html('admin/import', 1);
  assert.match(out, /1 will import/); assert.match(out, /Create 1 account\(s\)/); assert.match(out, /Already/);
  assert.ok(!/<b>subject<\/b>/.test(out));                       // message text is escaped
  assert.match(out, /id="kind"[^>]*>\s*<option value="students"/);   // the type selector has no blank choice; only the three account lists are offered (there is no enrollment list)
  assert.ok(!/value="subjects"|value="assignments"|value="enrollments"|Student enrollments/.test(out));
});

test('academics: terms only; programs and sections are listed read-only (no add forms, no subjects)', () => {
  const out = html('admin/academics', 0);
  assert.match(out, /Add term/); assert.match(out, /BSIT 2C/);
  assert.ok(!/Add section|Add program|Add subject|\/academics\/subjects|\/academics\/sections|\/academics\/programs/.test(out));
  assert.match(html('admin/academics', 1), /Import student accounts/);
});

test('users list shows what an instructor handles; no Teaching button; the enrollment page is read-only and derived', () => {
  const out = html('admin/users');
  assert.match(out, /<th>Section<\/th><th>Subjects<\/th>/); assert.match(out, /CCIT 106 · Apps<br>IT 201/); assert.match(out, /CCIT 106 \(BSIT 2C\)/); assert.ok(!/\/assignments/.test(out));
  const en = html('admin/enrollment', 0);
  assert.ok(!/Remove|\/remove|Enroll in a subject|name="subject_id"|kind=enrollments/.test(en)); assert.match(en, /not entered by hand/);
  assert.match(html('admin/enrollment', 1), /kind=instructors/);   // no subjects yet: points to the instructor import
  assert.ok(!/assignments/.test(html('admin/user_form', 1)));
});

test('clearance form: separate Print and Save-to-device buttons; save is a real download link; buttons are not printed', () => {
  const out = html('form');
  assert.match(out, /<button class="btn" type="button" data-print>[^<]*Print<\/button>/);
  assert.match(out, /<a class="btn btn-blue" href="\/forms\/1\/download" download>[^<]*Save to device \(PDF\)<\/a>/);
  assert.ok(!/Print \/ Save as PDF/.test(out));
  assert.match(out, /class="no-print"/);
  const detail = html('student/detail');
  assert.match(detail, /href="\/forms\/1\/download" download/);
});

test('printable form shows a saved signature image but refuses unsafe ones', () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
  const mk = (img) => render(V + 'form.ejs', { ...base, title: 'f', ...cases.filter((x) => x[0] === 'form')[0][1], signatures: { 4: { given_name: 'R', family_name: 'O', signed_at: new Date(), signature_hash: 'a'.repeat(64), signature_image: img } } });
  assert.match(mk(png), /<img src="data:image\/png;base64,iVBOR/);
  assert.ok(!/<img src="javascript/.test(mk('javascript:alert(1)')));
  assert.ok(!/image\/svg/.test(mk('data:image/svg+xml;base64,PHN2Zz4=')));
});

test('student import: program, department and section are columns; shows the e-mail-rule note; lists temporary passwords once', () => {
  const out = html('admin/import', 2);
  assert.match(out, /program \(e\.g\. BSIT\), department \(e\.g\. CCS\), section \(e\.g\. 2C\)/); assert.match(out, /Create 2 account\(s\)/); assert.match(out, /usual rule would give yvjacob@/);
  assert.match(out, /name="default_program" value="BSIT"/);                 // the commit form keeps the list-wide defaults
  assert.ok(!/Program of these students|name="program_id"|name="section_id"/.test(out));
  const done = html('admin/import_done');
  assert.match(done, /abc#Aa1/); assert.match(done, /not stored in readable form/); assert.match(done, /Not verified/);
  assert.match(done, /Not created \(1\)/); assert.match(done, /1 student account/);
  assert.match(done, /1 new program\(s\) and 2 new section\(s\) were added automatically/);
  assert.match(done, /6 subject enrollment\(s\) were added automatically/); assert.ok(!/kind=enrollments/.test(done));
  const noTerm = render(V + 'admin/import_done.ejs', { ...base, title: 't', kind: 'instructors', noun: 'instructor', idLabel: 'Employee ID', info: '', created: [], newSubjects: 2, noTerm: true, problems: [] });
  assert.match(noTerm, /2 new subject\(s\)/); assert.match(noTerm, /No current term is set yet/);
  const staff = html('admin/import_done', 1);
  assert.match(staff, /<th>Office<\/th>/); assert.match(staff, /zzz#Aa1/); assert.match(staff, /office staff account/);
});

test('payments: student sees Pay now / waiting / receipt, and the pay page shows wallets, the code and an error beside the field', () => {
  const st = html('student/detail');
  assert.match(st, /Pay now/); assert.match(st, /Waiting for the office to verify/); assert.match(st, /Receipt/); assert.match(st, /Not accepted: wrong ref/);
  const pay = html('student/pay', 0);
  assert.match(pay, /CLR-1-C1/); assert.match(pay, /0917/); assert.match(pay, /QR code of Alumni Treasurer/); assert.match(pay, /id="wallet_ref-err"/);
  assert.match(html('student/pay', 1), /waiting for the office to verify/); assert.match(html('student/pay', 2), /has not set up an e-wallet/);
});

test('payments: an office cannot clear while a fee is unpaid, but can verify or waive it; the QR upload is image-only', () => {
  const sd = html('staff/detail');
  assert.match(sd, /Payment needed/); assert.match(sd, /Waive this fee/); assert.match(sd, /Verify the payment/); assert.match(sd, /value="clear"[^>]*disabled/);
  assert.match(html('staff/payment', 0), /I found it: confirm the payment/);
  assert.match(html('admin/fees', 1), /accept="image\/png,image\/jpeg"/);
});

test('every fee a student owes is printed on the clearance form', () => {
  assert.match(html('form'), /Documentary fee/);
});

test('interface: theme picker with light and dark choices, grouped admin menu, user menu with log out', () => {
  const out = html('admin/dashboard');
  for (const t of ['light-ocean', 'light-forest', 'light-sunset', 'dark-midnight', 'dark-charcoal', 'dark-forest', 'auto']) assert.match(out, new RegExp('data-theme-set="' + t + '"'));
  assert.match(out, /<summary>People<\/summary>/); assert.match(out, /<summary>School setup<\/summary>/); assert.match(out, /<summary>Monitor<\/summary>/);
  assert.match(out, /Log out/); assert.match(out, /Change password/);
  assert.ok(!/data-theme-set/.test(html('login')));                                   // the login page has no picker: it uses the theme chosen on the front page
  assert.match(render(V + 'home.ejs', { term: 'x' }), /data-theme-set="dark-charcoal"/);   // the front page has it
  assert.match(out, /localStorage\.getItem\('teamrene-theme'\)/);                         // chosen theme is applied before the page paints (no flash)
});

test('interface: admin dashboard shows the getting-started list and hides secondary numbers', () => {
  const out = html('admin/dashboard');
  assert.match(out, /Getting started: 1 of 2 done/); assert.match(out, /<summary>More numbers<\/summary>/);
});

test('interface: students get a plain-language next step; new users default to a temporary password', () => {
  assert.match(html('student/dashboard'), /Your clearance is complete/);
  assert.match(html('student/detail', 0), /Pay ₱100\.00 to Alumni/);
  const uf = html('admin/user_form', 1);
  assert.match(uf, /<details[^>]*>\s*<summary>Change the password<\/summary>/);
  const nf = html('admin/user_form', 0);
  assert.match(nf, /I want to type a password myself/); assert.match(nf, /Create a temporary password for me/);
});

test('interface: staff screens offer payments only to offices; filters are tucked away', () => {
  const staff = render(V + 'staff/inbox.ejs', { ...base, title: 't', user: { ...base.user, role: 'staff', office_code: 'REG' }, ...cases.filter((x) => x[0] === 'staff/inbox')[0][1] });
  assert.match(staff, /href="\/staff\/payments"/); assert.match(staff, /<summary>Search and filter<\/summary>/); assert.match(staff, /href="\/reports"/);
  const dept = render(V + 'staff/inbox.ejs', { ...base, title: 't', user: { ...base.user, role: 'staff', office_code: 'DEPT' }, ...cases.filter((x) => x[0] === 'staff/inbox')[0][1] });
  assert.ok(!/href="\/staff\/payments"/.test(dept));
  const inst = render(V + 'staff/inbox.ejs', { ...base, title: 't', user: { ...base.user, role: 'instructor' }, ...cases.filter((x) => x[0] === 'staff/inbox')[0][1] });
  assert.match(inst, /My students/); assert.ok(!/href="\/staff\/payments"/.test(inst));
});

test('excuse letter: student form, signer screen, student status and printable form', () => {
  const tpl = (n) => cases.filter((x) => x[0] === n)[0][1];
  const letter = { file_name: 'Excuse letter.pdf', size_bytes: 1000, uploaded_at: d0 };
  const reviews = [{ approval_id: 9, label: 'Guidance Counselor', reviewer_name: 'Lourdes A', reviewed_at: later }];
  // student: the PDF box exists, the radios say which purposes need it, an error is shown
  const nw = render(V + 'student/new.ejs', { ...base, title: 't', ...tpl('student/new'), errors: { letter: 'The excuse letter must be a PDF file.' }, purposes: [{ id: 1, name: 'Leave of Absence', requires_letter: 1, instructor_stage: null }, { id: 2, name: 'Others', requires_letter: 0, instructor_stage: null }] });
  assert.match(nw, /id="letter_file"/); assert.match(nw, /data-letter="1"/); assert.match(nw, /data-letter="0"/); assert.match(nw, /must be a PDF file/); assert.match(nw, /\/js\/letter\.js/);
  // signer who has not read it yet: sees the button; after: sees the label
  const before = render(V + 'staff/detail.ejs', { ...base, title: 't', ...tpl('staff/detail'), readOnly: false, letter, letterReviews: [], letterReviewed: false });
  assert.match(before, /Mark as read and approved/); assert.match(before, /\/staff\/approvals\/\d+\/letter"/);
  const after = render(V + 'staff/detail.ejs', { ...base, title: 't', ...tpl('staff/detail'), readOnly: false, letter, letterReviews: reviews, letterReviewed: true });
  assert.match(after, /Read and approved ✓/); assert.ok(!/Mark as read and approved/.test(after)); assert.match(after, /Guidance Counselor/);
  // student sees who read it; printable form lists it
  const st = render(V + 'student/detail.ejs', { ...base, title: 't', user: { ...base.user, role: 'student' }, ...cases.filter((x) => x[0] === 'student/detail')[0][1], letter, letterReviews: reviews });
  assert.match(st, /Read and approved by <b>Guidance Counselor/); assert.match(st, /\/student\/clearances\/\d+\/letter/);
  const fm = render(V + 'form.ejs', { ...base, title: 't', ...tpl('form'), letter, letterReviews: reviews });
  assert.match(fm, /Excuse letter:/); assert.match(fm, /Read and approved by: Guidance Counselor/);
  // purposes without a letter show none of this
  assert.ok(!/Excuse letter/.test(render(V + 'student/detail.ejs', { ...base, title: 't', user: { ...base.user, role: 'student' }, ...cases.filter((x) => x[0] === 'student/detail')[0][1] })));
});

test('temporary passwords by e-mail: on-screen password only when the e-mail did not go out', () => {
  const user = { ...base.user, role: 'admin' };
  const created = { id: 3, role: 'student', office_code: null, given_name: 'Pia', family_name: 'L', email: 'pia@my.cspc.edu.ph' };
  const one = (extra) => render(V + 'admin/user_created.ejs', { ...base, user, title: 't', created, tempPassword: null, ...extra });
  const sent = one({ mail: { sent: true, error: '' } });
  assert.match(sent, /e-mailed to pia@my\.cspc\.edu\.ph/); assert.ok(!/Secret#Aa1/.test(sent));
  const failed = one({ mail: { sent: false, error: 'The e-mail service refused it (401)' }, tempPassword: 'Secret#Aa1' });
  assert.match(failed, /could not be sent/); assert.match(failed, /Secret#Aa1/);
  assert.match(one({ tempPassword: 'Secret#Aa1' }), /Secret#Aa1/);   // e-mail not set up: exactly as before
  const rows = [{ given_name: 'A', family_name: 'One', student_no: '1', email: 'a@x', password: 'PW-A#1', mailSent: true }, { given_name: 'B', family_name: 'Two', student_no: '2', email: 'b@x', password: 'PW-B#2', mailSent: false, mailError: 'bad address' }];
  const bulk = render(V + 'admin/import_done.ejs', { ...base, user, title: 't', kind: 'students', noun: 'student', idLabel: 'Student no.', info: '', created: rows, newPrograms: 0, newSections: 0, problems: [], mailed: { sent: 1, failed: 1 } });
  assert.match(bulk, /1 temporary password\(s\) were <b>e-mailed/); assert.match(bulk, /1 could not be e-mailed/);
  assert.ok(!/PW-A#1/.test(bulk)); assert.match(bulk, /PW-B#2/); assert.match(bulk, /✔ E-mailed/);
  const rp = render(V + 'admin/password_reset.ejs', { ...base, user, title: 't', target: { given_name: 'Pia', family_name: 'L', email: 'pia@my.cspc.edu.ph' }, mail: { sent: true, error: '' }, tempPassword: null });
  assert.match(rp, /e-mailed to pia@my\.cspc\.edu\.ph/);
  const rp2 = render(V + 'admin/password_reset.ejs', { ...base, user, title: 't', target: { given_name: 'Pia', family_name: 'L', email: 'p@x' }, mail: null, tempPassword: 'Zed#Aa1' });
  assert.match(rp2, /Zed#Aa1/);
});
test('the header stays on screen while scrolling', () => {
  const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');
  assert.match(css, /\.topbar \{[^}]*position:sticky;[^}]*top:0/);
});

test('login page: Home link inside the card, no theme button (the theme chosen on the front page applies automatically)', () => {
  const h = render(V + 'login.ejs', { ...base, errors: [], old: {} });
  assert.match(h, /<div class="login-card">\s*<a class="login-home" href="\/">/);
  assert.ok(!/theme-menu/.test(h));
  assert.match(h, /id="theme-boot"|data-theme|localStorage/);   // still reads the saved theme
});

test('Cashier step: shows as Step 1 (receipt, no signature), locks other fees until paid, and prints as receipt only', () => {
  const cash = ap({ id: 10, office_code: 'CASH', stage: 0, status: 'cleared', label: 'Cashier', remarks: 'Receipt OR-2026-000001', acted_at: d0 });
  const open = ap({ id: 10, office_code: 'CASH', stage: 0, status: 'pending', label: 'Cashier' });
  const alum = { id: 2, office_code: 'ALUM', description: 'Alumni fee', office_name: 'Alumni Treasurer', amount_cents: 10000, status: 'unpaid' };
  const cfee = { id: 1, office_code: 'CASH', description: 'Clearance fee (Cashier)', office_name: 'Cashier', amount_cents: 10000, status: 'unpaid' };
  const detail = (rs, ch) => render(V + 'student/detail.ejs', { ...base, title: 't', user: { ...base.user, role: 'student' }, request: req, rows: rs, issues: [], progress: R.progress(rs), cert: null, certStatus: 'invalid', qr: '', verifyUrl: '', requestOverdue: false, next: { tone: 'info', title: 'n', text: 't', action: null }, charges: ch });
  const locked = detail([open, ap({ id: 11, stage: 1, eligible_at: null })], [cfee, alum]);
  assert.match(locked, /Step 1 · Pay the Cashier/); assert.match(locked, /Pay the Cashier first/); assert.match(locked, /\/student\/charges\/1\/pay/);
  assert.ok(!/\/student\/charges\/2\/pay/.test(locked));
  const released = detail([cash, ap({ id: 11, stage: 1 })], [{ ...cfee, status: 'paid', payment_id: 3 }, alum]);
  assert.match(released, /Paid · Receipt OR-2026-000001/); assert.match(released, /\/student\/charges\/2\/pay/);
  const form = render(V + 'form.ejs', { ...base, title: 't', request: { ...req, status: 'in_progress' }, rows: [cash], issues: [], student: { given_name: 'P', middle_name: 'J', family_name: 'L', student_no: '1', program: 'BSIT', year_level: 2, section_label: 'BSIT 2C' }, signatures: {}, charges: [], cert: null, certStatus: 'invalid', qr: '', verifyUrl: '' });
  assert.match(form, /Receipt only \(no signature\)/);
});
