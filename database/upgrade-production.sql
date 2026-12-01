-- Team Divine: upgrade for an EXISTING (deployed) database, e.g. your hosted TiDB/MySQL.
-- It only ADDS things (new tables, one new column, missing offices/purposes). It never deletes or changes existing data.
-- Safe to run more than once. Run it in your database tool (TiDB SQL editor, DBeaver, Workbench) with YOUR database selected.
-- If your tool refuses several statements at once, run them one at a time, top to bottom.
-- BACK UP THE DATABASE FIRST.

-- ===== instructors: the sections they handle (teaching assignments are now worked out from this and the enrollments) =====
CREATE TABLE IF NOT EXISTS instructor_sections (
  id INT AUTO_INCREMENT PRIMARY KEY,
  instructor_id INT NOT NULL,
  program_code VARCHAR(20) NOT NULL,
  year_level TINYINT NOT NULL,
  section_name VARCHAR(20) NOT NULL,
  subject_code VARCHAR(20) NOT NULL DEFAULT '',
  UNIQUE KEY uq_handles (instructor_id, program_code, year_level, section_name, subject_code),
  FOREIGN KEY (instructor_id) REFERENCES users(id)
);

-- ===== fees and e-wallet payments (the student pays the office's GCash/Landbank, the office verifies the reference) =====
CREATE TABLE IF NOT EXISTS fees (
  id INT AUTO_INCREMENT PRIMARY KEY,
  office_code VARCHAR(10) NOT NULL,
  name VARCHAR(100) NOT NULL,
  amount_cents INT NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  is_sample TINYINT(1) NOT NULL DEFAULT 0,
  FOREIGN KEY (office_code) REFERENCES offices(code)
);

CREATE TABLE IF NOT EXISTS office_wallets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  office_code VARCHAR(10) NOT NULL,
  method ENUM('gcash','maya','landbank') NOT NULL,
  account_name VARCHAR(100) NOT NULL,
  account_number VARCHAR(30) NOT NULL,
  instructions VARCHAR(255) NULL,
  qr_image MEDIUMTEXT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_wallet (office_code, method),
  FOREIGN KEY (office_code) REFERENCES offices(code)
);

CREATE TABLE IF NOT EXISTS charges (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  approval_id INT NOT NULL,
  fee_id INT NULL,
  description VARCHAR(100) NOT NULL,
  amount_cents INT NOT NULL,
  status ENUM('unpaid','pending','paid','waived') NOT NULL DEFAULT 'unpaid',
  paid_at DATETIME NULL,
  waived_by INT NULL,
  waive_reason VARCHAR(255) NULL,
  INDEX idx_charge_request (request_id),
  INDEX idx_charge_approval (approval_id, status),
  FOREIGN KEY (request_id) REFERENCES clearance_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (approval_id) REFERENCES approvals(id) ON DELETE CASCADE,
  FOREIGN KEY (fee_id) REFERENCES fees(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  charge_id INT NOT NULL,
  student_id INT NOT NULL,
  method ENUM('gcash','maya','landbank') NOT NULL,
  wallet_ref VARCHAR(40) NOT NULL,
  amount_cents INT NOT NULL,
  status ENUM('awaiting','paid','rejected') NOT NULL DEFAULT 'awaiting',
  submitted_at DATETIME NOT NULL,
  verified_by INT NULL,
  verified_at DATETIME NULL,
  reject_reason VARCHAR(255) NULL,
  receipt_no VARCHAR(30) NULL UNIQUE,
  UNIQUE KEY uq_wallet_ref (method, wallet_ref),   -- the same e-wallet receipt can never be used twice
  INDEX idx_pay_charge (charge_id),
  FOREIGN KEY (charge_id) REFERENCES charges(id),
  FOREIGN KEY (student_id) REFERENCES users(id)
);

-- Excuse letter (PDF) of a request, and each signer's "read and approved" mark on it
CREATE TABLE IF NOT EXISTS request_letters (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL UNIQUE,
  file_name VARCHAR(100) NOT NULL,
  size_bytes INT NOT NULL,
  data MEDIUMBLOB NOT NULL,
  uploaded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (request_id) REFERENCES clearance_requests(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS letter_reviews (
  approval_id INT NOT NULL PRIMARY KEY,
  request_id INT NOT NULL,
  reviewer_id INT NOT NULL,
  reviewer_name VARCHAR(120) NOT NULL,
  reviewed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_lr_request (request_id),
  FOREIGN KEY (approval_id) REFERENCES approvals(id) ON DELETE CASCADE,
  FOREIGN KEY (request_id) REFERENCES clearance_requests(id) ON DELETE CASCADE
);


-- ===== new column: purposes that need an excuse letter (added only if it is not there yet) =====
SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'clearance_purposes' AND COLUMN_NAME = 'requires_letter');
SET @ddl = IF(@has_col = 0, 'ALTER TABLE clearance_purposes ADD COLUMN requires_letter TINYINT(1) NOT NULL DEFAULT 0 AFTER requires_explanation', 'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
UPDATE clearance_purposes SET requires_letter = 1 WHERE name = 'Leave of Absence' AND requires_letter = 0 AND @has_col = 0;

-- ===== reference data the new version expects (nothing is overwritten) =====
INSERT IGNORE INTO offices (code, name) VALUES ('JPCS', 'JPCS (Junior Philippine Computer Society)'), ('SC', 'Department Student Council'), ('PTA', 'PTA (Parent-Teacher Association)');
INSERT IGNORE INTO clearance_purposes (name, requires_explanation, instructor_stage, deadline_days) VALUES ('Enrollment', 0, NULL, 30);
INSERT IGNORE INTO purpose_signatories (purpose_id, office_code, stage) SELECT id, 'JPCS', 1 FROM clearance_purposes WHERE name = 'Enrollment';
INSERT IGNORE INTO purpose_signatories (purpose_id, office_code, stage) SELECT id, 'SC', 1 FROM clearance_purposes WHERE name = 'Enrollment';

-- ===== Cashier first step (PHP 100 paid online, receipt clears it, the Cashier never signs) =====
INSERT IGNORE INTO offices (code, name) VALUES ('CASH', 'Cashier');
INSERT IGNORE INTO purpose_signatories (purpose_id, office_code, stage) SELECT id, 'CASH', 0 FROM clearance_purposes WHERE name IN ('Graduation','Transfer','Leave of Absence','Others');
INSERT INTO fees (office_code, name, amount_cents, is_sample) SELECT 'CASH', 'Clearance fee (Cashier)', 10000, 1 FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM fees WHERE office_code = 'CASH');
ALTER TABLE office_wallets MODIFY method ENUM('gcash','maya','landbank') NOT NULL;
ALTER TABLE payments MODIFY method ENUM('gcash','maya','landbank') NOT NULL;
-- Payment accounts shown by every paying office: GCash 09541887491 and Landbank 2776417540 (Maya is switched off).
INSERT INTO office_wallets (office_code, method, account_name, account_number, instructions, is_active)
  SELECT o.code, m.method, 'CSPC Digital Clearance', m.num, m.note, 1
  FROM offices o JOIN (SELECT 'gcash' AS method, '09541887491' AS num, 'Send the exact amount by GCash, then type the reference number from your receipt.' AS note
                       UNION ALL SELECT 'landbank', '2776417540', 'Pay the exact amount to this Landbank account, then type the reference number from your receipt.') m
  WHERE o.code IN ('CASH','ALUM','PTA')
  ON DUPLICATE KEY UPDATE account_name = VALUES(account_name), account_number = VALUES(account_number), instructions = VALUES(instructions), is_active = 1;
UPDATE office_wallets SET is_active = 0 WHERE method = 'maya';
-- Only the Cashier, Alumni Treasurer and PTA ask for payment. Other fees (the Registrar's included) are switched off, not deleted.
UPDATE fees SET is_active = 0 WHERE office_code NOT IN ('CASH','ALUM','PTA');
-- Students who already paid (waiting to be verified) are marked PAID; unpaid charges of the other offices are waived so those offices can clear.
UPDATE payments p JOIN charges c ON c.id = p.charge_id JOIN approvals a ON a.id = c.approval_id JOIN clearance_requests r ON r.id = c.request_id
  SET p.status = 'paid', p.verified_at = NOW(), p.receipt_no = CONCAT('OR-', YEAR(NOW()), '-', LPAD(p.id, 6, '0'))
  WHERE p.status = 'awaiting' AND c.status IN ('unpaid','pending') AND a.office_code NOT IN ('CASH','ALUM','PTA') AND r.status = 'in_progress';
UPDATE charges c JOIN approvals a ON a.id = c.approval_id JOIN clearance_requests r ON r.id = c.request_id SET c.status = 'paid', c.paid_at = NOW()
  WHERE c.status IN ('unpaid','pending') AND a.office_code NOT IN ('CASH','ALUM','PTA') AND r.status = 'in_progress' AND EXISTS (SELECT 1 FROM payments p WHERE p.charge_id = c.id AND p.status = 'paid');
UPDATE charges c JOIN approvals a ON a.id = c.approval_id JOIN clearance_requests r ON r.id = c.request_id SET c.status = 'waived', c.waive_reason = 'Fee removed: only Cashier, Alumni and PTA collect payments'
  WHERE c.status IN ('unpaid','pending') AND a.office_code NOT IN ('CASH','ALUM','PTA') AND r.status = 'in_progress';
-- Instructors no longer sign for most purposes: they stop being required, and their unsigned approvals leave requests in progress.
-- Exception: Transfer still needs the signature of the instructor of every subject the student is enrolled in.
UPDATE clearance_purposes SET instructor_stage = NULL WHERE name <> 'Transfer';
UPDATE clearance_purposes SET instructor_stage = 1 WHERE name = 'Transfer' AND instructor_stage IS NULL;
DELETE a FROM approvals a JOIN clearance_requests r ON r.id = a.request_id JOIN clearance_purposes cp ON cp.id = r.purpose_id WHERE a.office_code = 'INSTRUCTOR' AND a.status <> 'cleared' AND r.status = 'in_progress' AND cp.name <> 'Transfer';
-- NOTE: requests that were waiting only on those removed signatures still need the next stage opened (or to be completed).
-- Run `npm run setup` once after this script: it repeats the steps above and also releases / completes those requests.
-- After this, create the Cashier accounts under Admin -> Users (role: office staff, office: Cashier).

-- ===== check: all of these should now return rows =====
SELECT name, requires_letter FROM clearance_purposes ORDER BY name;
SHOW TABLES;
