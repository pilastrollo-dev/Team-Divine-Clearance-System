// npm run setup -> creates the database, tables and SAMPLE data (only when the users table is empty).
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const R = require('../lib/rules');
const E = require('../lib/emailGen');

const { COLLEGE, people } = require('./sampleUsers');

// Policy: only the CASHIER (PHP 100), the ALUMNI TREASURER and the PTA ask for payment; only OFFICES sign, except TRANSFER, which also needs the signature of the student's own subject instructors.
// Safe to run repeatedly. Fixes requests that are already in progress so nobody stays stuck on a removed fee or signer.
const PAYING = ['CASH', 'ALUM', 'PTA'];
async function applyOfficesOnlyPolicy(conn) {
  // 1. Fees of any other office (the Registrar's included) are switched off, not deleted, so the admin could turn one back on.
  await conn.query('UPDATE fees SET is_active = 0 WHERE office_code NOT IN (?)', [PAYING]);
  // 2. Charges already on in-progress requests: a student who already paid (waiting to be verified) is marked PAID;
  //    an unpaid charge of an office that no longer charges is waived, so that office can clear the student.
  const where = "c.status IN ('unpaid','pending') AND a.office_code NOT IN (?) AND r.status = 'in_progress'";
  const join = 'FROM charges c JOIN approvals a ON a.id = c.approval_id JOIN clearance_requests r ON r.id = c.request_id';
  await conn.query("UPDATE payments p JOIN charges c ON c.id = p.charge_id JOIN approvals a ON a.id = c.approval_id JOIN clearance_requests r ON r.id = c.request_id " +
    "SET p.status = 'paid', p.verified_at = NOW(), p.receipt_no = CONCAT('OR-', YEAR(NOW()), '-', LPAD(p.id, 6, '0')) WHERE p.status = 'awaiting' AND " + where, [PAYING]);
  const [paid] = await conn.query("UPDATE charges c JOIN approvals a ON a.id = c.approval_id JOIN clearance_requests r ON r.id = c.request_id SET c.status = 'paid', c.paid_at = NOW() WHERE " + where +
    ' AND EXISTS (SELECT 1 FROM payments p WHERE p.charge_id = c.id AND p.status = \'paid\')', [PAYING]);
  const [waived] = await conn.query("UPDATE charges c JOIN approvals a ON a.id = c.approval_id JOIN clearance_requests r ON r.id = c.request_id SET c.status = 'waived', c.waive_reason = 'Fee removed: only Cashier, Alumni and PTA collect payments' WHERE " + where, [PAYING]);
  // 3. Instructors no longer sign: purposes stop requiring them and their unsigned approvals are removed from requests in progress.
  //    Exception: TRANSFER still needs the signature of the instructor of every subject the student is enrolled in.
  await conn.query("UPDATE clearance_purposes SET instructor_stage = NULL WHERE instructor_stage IS NOT NULL AND name <> 'Transfer'");
  await conn.query("UPDATE clearance_purposes SET instructor_stage = 1 WHERE name = 'Transfer' AND instructor_stage IS NULL");
  const [gone] = await conn.query("DELETE a FROM approvals a JOIN clearance_requests r ON r.id = a.request_id JOIN clearance_purposes cp ON cp.id = r.purpose_id WHERE a.office_code = 'INSTRUCTOR' AND a.status <> 'cleared' AND r.status = 'in_progress' AND cp.name <> 'Transfer'");
  // 4. Let those requests continue: open the next stage, or finish them when nothing is left to sign.
  const [[qv]] = await conn.query("SELECT COALESCE((SELECT value FROM settings WHERE key_name = 'qr_valid_days'), '90') AS qr, COALESCE((SELECT value FROM settings WHERE key_name = 'due_hours'), '48') AS due");
  const [reqs] = await conn.query("SELECT id FROM clearance_requests WHERE status = 'in_progress'");
  let moved = 0, finished = 0;
  for (const rq of reqs) {
    const [all] = await conn.query('SELECT id, office_code, stage, status, eligible_at FROM approvals WHERE request_id = ?', [rq.id]);
    const [issues] = await conn.query('SELECT status FROM compliance_records WHERE request_id = ?', [rq.id]);
    const now = new Date();
    if (R.isComplete(all) && !issues.some((i) => i.status === 'open')) {
      await conn.query("UPDATE clearance_requests SET status = 'completed', completed_at = ? WHERE id = ?", [now, rq.id]);
      const [has] = await conn.query('SELECT 1 FROM certificates WHERE request_id = ?', [rq.id]);
      if (!has.length) await conn.query('INSERT INTO certificates (request_id, token, issued_at, expires_at) VALUES (?,?,?,?)', [rq.id, crypto.randomBytes(16).toString('hex'), now, new Date(now.getTime() + Number(qv.qr) * 86400000)]);
      finished++;
    } else {
      const ids = R.nextEligible(all, issues);
      if (ids.length) { await conn.query('UPDATE approvals SET eligible_at = ?, due_at = ? WHERE id IN (?)', [now, R.dueAt(now, Number(qv.due)), ids]); moved += ids.length; }
    }
  }
  console.log('Offices-only policy: ' + paid.affectedRows + ' charge(s) marked paid, ' + waived.affectedRows + ' removed fee(s) waived, ' + gone.affectedRows + ' instructor signature(s) removed; ' + moved + ' approval(s) released, ' + finished + ' clearance(s) completed.');
}

// Reference data that must also exist on databases created by an older version (safe to run repeatedly).
async function ensureReferenceData(conn) {
  for (const o of [['JPCS', 'JPCS (Junior Philippine Computer Society)'], ['SC', 'Department Student Council'], ['PTA', 'PTA (Parent-Teacher Association)']]) await conn.query('INSERT IGNORE INTO offices (code, name) VALUES (?,?)', o);
  await conn.query("INSERT IGNORE INTO clearance_purposes (name, requires_explanation, instructor_stage, deadline_days) VALUES ('Enrollment', 0, NULL, 30)");
  const [[enr]] = await conn.query("SELECT id FROM clearance_purposes WHERE name = 'Enrollment'");
  for (const c of ['JPCS', 'SC']) await conn.query('INSERT IGNORE INTO purpose_signatories (purpose_id, office_code, stage) VALUES (?,?,1)', [enr.id, c]);
  // Cashier: the first step. The student pays PHP 100 online, the Cashier verifies it and the receipt clears this step (the Cashier never signs).
  await conn.query("INSERT IGNORE INTO offices (code, name) VALUES ('CASH', 'Cashier')");
  await conn.query("INSERT IGNORE INTO purpose_signatories (purpose_id, office_code, stage) SELECT id, 'CASH', 0 FROM clearance_purposes WHERE name IN ('Graduation','Transfer','Leave of Absence','Others')");
  await applyOfficesOnlyPolicy(conn);
  // The payment accounts every paying office shows to students: GCash and Landbank (these replace Maya).
  const ACCOUNTS = [['gcash', '09541887491', 'Send the exact amount by GCash, then type the reference number from your receipt.'],
    ['landbank', '2776417540', 'Pay the exact amount to this Landbank account (over the counter, online banking or transfer), then type the reference number from your receipt.']];
  const setWallets = async (office) => {
    for (const [method, number, note] of ACCOUNTS) {
      await conn.query('INSERT IGNORE INTO office_wallets (office_code, method, account_name, account_number, instructions) VALUES (?,?,?,?,?)', [office, method, 'CSPC Digital Clearance', number, note]);
      // placeholder (SAMPLE) rows get the real number; anything an admin already edited is left alone
      await conn.query("UPDATE office_wallets SET account_name = 'CSPC Digital Clearance', account_number = ?, instructions = ?, is_active = 1 WHERE office_code = ? AND method = ? AND account_name LIKE 'SAMPLE%'", [number, note, office, method]);
    }
    await conn.query("UPDATE office_wallets SET is_active = 0 WHERE office_code = ? AND method = 'maya'", [office]);
  };
  // SAMPLE fees and wallets: replace with the real amounts and the offices' real e-wallet numbers under Admin -> Fees
  for (const [office, name, cents] of [['CASH', 'Clearance fee (Cashier)', 10000], ['ALUM', 'Alumni membership fee (sample)', 10000], ['PTA', 'PTA contribution (sample)', 15000]]) {
    const [[has]] = await conn.query('SELECT COUNT(*) AS n FROM fees WHERE office_code = ?', [office]);
    if (has.n === 0) await conn.query('INSERT INTO fees (office_code, name, amount_cents, is_sample) VALUES (?,?,?,1)', [office, name, cents]);
    await setWallets(office);
  }
}

(async () => {
  const name = process.env.DB_NAME || 'teamrene_clearance';
const conn = await mysql.createConnection({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  multipleStatements: true,
  ssl: process.env.DB_SSL === 'true'
    ? {
        minVersion: 'TLSv1.2',
      }
    : undefined,
});
  await conn.query('CREATE DATABASE IF NOT EXISTS `' + name + '` CHARACTER SET utf8mb4');
  await conn.query('USE `' + name + '`');
  await conn.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  // Upgrade older databases in place (keeps all data).
  for (const [table, column] of [['users', 'signature_image'], ['signatures', 'signature_image']]) {
    const [has] = await conn.query('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [name, table, column]);
    if (!has.length) { await conn.query('ALTER TABLE `' + table + '` ADD COLUMN `' + column + '` MEDIUMTEXT NULL'); console.log('Added column ' + table + '.' + column); }
  }
  {   // older databases: purposes.requires_letter (Leave of Absence asks for an excuse letter)
    const [hasLetterCol] = await conn.query("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'clearance_purposes' AND COLUMN_NAME = 'requires_letter'", [name]);
    if (!hasLetterCol.length) {
      await conn.query('ALTER TABLE clearance_purposes ADD COLUMN requires_letter TINYINT(1) NOT NULL DEFAULT 0 AFTER requires_explanation');
      await conn.query("UPDATE clearance_purposes SET requires_letter = 1 WHERE name = 'Leave of Absence'");
      console.log('Added clearance_purposes.requires_letter (Leave of Absence now asks for an excuse letter).');
    }
  }
  for (const t of ['office_wallets', 'payments']) {   // older databases: allow the new 'landbank' method (old 'maya' rows are kept for history)
    const [[col]] = await conn.query("SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = 'method'", [name, t]);
    if (col && !/landbank/.test(col.t)) { await conn.query('ALTER TABLE `' + t + "` MODIFY method ENUM('gcash','maya','landbank') NOT NULL"); console.log('Table ' + t + ': added the Landbank payment method.'); }
  }
  console.log('Tables ready in database "' + name + '".');

  const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM users');
  if (n > 0) { await ensureReferenceData(conn); console.log('Users already exist; sample accounts not added (offices, the Enrollment purpose and sample fees were checked).'); return conn.end(); }

  // --- academics (SAMPLE) ---
  await conn.query("INSERT INTO terms (academic_year, semester, is_current) VALUES ('2026-2027','1st Sem',1)");
  await conn.query('INSERT INTO programs (code, name, college) VALUES (?,?,?)', ['BSIT', 'BS Information Technology', COLLEGE]);
  await conn.query("INSERT INTO sections (program_id, year_level, name) VALUES (1,2,'C'),(1,2,'D')");
  await conn.query("INSERT INTO subjects (code, title) VALUES ('CCIT 106','Application Development (sample title)'),('IT 201','Data Structures (sample title)'),('MATH 101','Discrete Math (sample title)')");

  // --- offices, purposes, required signatories ---
  const offs = [['ACCT', 'Accountant III / Accounting Office'], ['GUID', 'Guidance Counselor'], ['SAS', 'Director, Student Affairs and Services Office'],
    ['ALUM', 'Alumni Treasurer'], ['CSC', 'CSC Treasurer'], ['LIB', 'Library'], ['LAB', 'Laboratory / Equipment Office'],
    ['CASH', 'Cashier'], ['REG', 'College Registrar'], ['DEAN', 'Concerned Dean'], ['DEPT', 'Department Head'], ['PTA', 'PTA (Parent-Teacher Association)'],
    ['JPCS', 'JPCS (Junior Philippine Computer Society)'], ['SC', 'Department Student Council']];
  for (const o of offs) await conn.query('INSERT INTO offices (code, name) VALUES (?,?)', o);
  await conn.query("INSERT INTO clearance_purposes (name, requires_explanation, instructor_stage, deadline_days) VALUES ('Graduation',0,NULL,30),('Transfer',0,1,30),('Leave of Absence',0,NULL,30),('Others',1,NULL,30)");
  await conn.query("UPDATE clearance_purposes SET requires_letter = 1 WHERE name = 'Leave of Absence'");
  await conn.query("INSERT INTO clearance_purposes (name, requires_explanation, instructor_stage, deadline_days) VALUES ('Enrollment',0,NULL,30)");   // only JPCS and the department student council sign;
  const stage = { CASH: 0, ACCT: 1, GUID: 1, SAS: 1, ALUM: 1, CSC: 1, LIB: 1, PTA: 1, JPCS: 1, SC: 1, REG: 2, DEAN: 3 };
  const req = { 1: ['CASH', 'ACCT', 'GUID', 'SAS', 'ALUM', 'CSC', 'LIB', 'PTA', 'REG', 'DEAN'], 2: ['CASH', 'ACCT', 'GUID', 'SAS', 'CSC', 'LIB', 'PTA', 'REG', 'DEAN'],
    3: ['CASH', 'ACCT', 'GUID', 'SAS', 'REG', 'DEAN'], 4: ['CASH', 'ACCT', 'GUID', 'SAS', 'REG', 'DEAN'], 5: ['JPCS', 'SC'] };
  for (const [pid, codes] of Object.entries(req)) for (const c of codes) await conn.query('INSERT INTO purpose_signatories (purpose_id, office_code, stage) VALUES (?,?,?)', [pid, c, stage[c]]);
  const defaults = { due_hours: 48, remind_every_hours: 24, escalate_after_hours: 24, due_soon_hours: 24, escalate_to_dept_head: 1, qr_valid_days: 90 };
  for (const [k, v] of Object.entries(defaults)) await conn.query('INSERT INTO settings (key_name, value) VALUES (?,?)', [k, String(v)]);

  // --- users (all SAMPLE) ---
  const [secs] = await conn.query('SELECT s.id, CONCAT(p.code, " ", s.year_level, s.name) AS label, s.program_id, s.year_level FROM sections s JOIN programs p ON p.id = s.program_id');
  const bySection = Object.fromEntries(secs.map((s) => [s.label, s]));
  const byKey = {};   // employee_id or student_no -> new user id
  console.log('SAMPLE accounts created (email / password):');
  for (const x of people()) {
    const email = E.suggest(x.role === 'student' ? 'student' : 'staff', { given_name: x.given, family_name: x.family }).email;
    const sec = x.section ? bySection[x.section] : null;
    const [r] = await conn.query(
      'INSERT INTO users (role, given_name, family_name, email, password_hash, student_no, employee_id, department, program_id, section_id, year_level, college, office_code, is_sample) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1)',
      [x.role, x.given, x.family, email, await bcrypt.hash(x.password, 10), x.student_no || null, x.employee_id || null, x.dept || null,
        sec ? sec.program_id : null, sec ? sec.id : null, sec ? sec.year_level : null, x.role === 'student' ? COLLEGE : x.college || null, x.office || null]);
    byKey[x.student_no || x.employee_id] = r.insertId;
    console.log('  ' + (x.office || x.role).padEnd(11) + (x.given + ' ' + x.family).padEnd(24) + email.padEnd(40) + x.password);
  }

  // --- enrollment + teaching assignments (SAMPLE): 2C and 2D have different instructors ---
  const s2C = bySection['BSIT 2C'].id, s2D = bySection['BSIT 2D'].id;
  for (const [stu, sec] of [[byKey['2022-0001'], s2C], [byKey['2022-0002'], s2D]]) for (const sub of [1, 2, 3]) await conn.query('INSERT INTO enrollments (student_id, subject_id, section_id, term_id) VALUES (?,?,?,1)', [stu, sub, sec]);
  const assign = [['EMP-1001', 1, s2C], ['EMP-1003', 2, s2C], ['EMP-1002', 3, s2C], ['EMP-1004', 1, s2D], ['EMP-1005', 2, s2D], ['EMP-1006', 3, s2D]];
  for (const [emp, sub, sec] of assign) await conn.query('INSERT INTO teaching_assignments (instructor_id, subject_id, section_id, term_id) VALUES (?,?,?,1)', [byKey[emp], sub, sec]);
  for (const [emp, label] of [['EMP-1001', ['BSIT', 2, 'C']], ['EMP-1003', ['BSIT', 2, 'C']], ['EMP-1002', ['BSIT', 2, 'C']], ['EMP-1004', ['BSIT', 2, 'D']], ['EMP-1005', ['BSIT', 2, 'D']], ['EMP-1006', ['BSIT', 2, 'D']]])
    await conn.query('INSERT INTO instructor_sections (instructor_id, program_code, year_level, section_name, subject_code) VALUES (?,?,?,?,?)', [byKey[emp], label[0], label[1], label[2], emp === 'EMP-1001' || emp === 'EMP-1004' ? 'CCIT 106' : emp === 'EMP-1003' || emp === 'EMP-1005' ? 'IT 201' : 'MATH 101']);
  console.log('Sample enrollment: Pia (BSIT 2C) and Analiza (BSIT 2D) have different instructors for the same subjects.');
  await ensureReferenceData(conn);
  await conn.end();
})().catch((e) => { console.error('Setup failed:', e.code || e.message || e); process.exit(1); });
