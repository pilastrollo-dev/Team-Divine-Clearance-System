const { db } = require('../db');
const { secKey } = require('../lib/importer');

let termCache = { at: 0, row: null };

// Counts used by the admin "getting started" checklist.
async function setupStatus() {
  const [[r]] = await db.query(
    "SELECT (SELECT COUNT(*) FROM terms WHERE is_current = 1) AS term, (SELECT COUNT(*) FROM programs) AS programs, (SELECT COUNT(*) FROM sections) AS sections, " +
    "(SELECT COUNT(*) FROM users WHERE role = 'student') AS students, (SELECT COUNT(*) FROM users WHERE role = 'instructor') AS instructors, " +
    "(SELECT COUNT(*) FROM teaching_assignments) AS assignments, (SELECT COUNT(*) FROM enrollments) AS enrollments, (SELECT COUNT(*) FROM office_wallets WHERE is_active = 1) AS wallets");
  return r;
}

async function currentTerm() {
  if (Date.now() - termCache.at < 30000) return termCache.row;
  const [rows] = await db.query('SELECT id, academic_year, semester FROM terms WHERE is_current = 1 LIMIT 1');
  termCache = { at: Date.now(), row: rows[0] ? { ...rows[0], label: rows[0].semester + ' SY ' + rows[0].academic_year.replace('-', '–') } : null };
  return termCache.row;
}
const termLabel = (t) => t.semester + ' SY ' + String(t.academic_year).replace('-', '–');

async function terms() {
  const [rows] = await db.query('SELECT id, academic_year, semester, is_current FROM terms ORDER BY academic_year DESC, semester');
  return rows.map((t) => ({ ...t, label: termLabel(t) }));
}
async function addTerm(year, sem) { await db.query('INSERT INTO terms (academic_year, semester) VALUES (?,?)', [year, sem]); }
async function setCurrentTerm(id) {
  await db.query('UPDATE terms SET is_current = (id = ?)', [id]); termCache = { at: 0, row: null };
  await syncEnrollments(id);   // the new term: students are enrolled in what the instructors of their section handle
  await syncAssignments(id);   // ...and the instructors get their teaching assignments
}

// Programs and sections are created by the student import (never typed in by hand).
async function programs() { const [r] = await db.query('SELECT id, code, name, college FROM programs ORDER BY code'); return r; }
async function sections() {
  const [r] = await db.query("SELECT s.id, s.program_id, p.code AS program_code, s.year_level, s.name, CONCAT(p.code, ' ', s.year_level, s.name) AS label FROM sections s JOIN programs p ON p.id = s.program_id ORDER BY p.code, s.year_level, s.name");
  return r;
}
async function subjects() { const [r] = await db.query('SELECT id, code, title FROM subjects ORDER BY code'); return r; }

// ----- bulk import (validation is in lib/importer.js; these only read lookups and write validated rows) -----
async function importContext() {
  const [subs] = await db.query('SELECT id, code FROM subjects');
  const [allUsers] = await db.query('SELECT id, role, email, student_no, employee_id, college FROM users');
  const [offs] = await db.query('SELECT code, name FROM offices WHERE is_active = 1');
  const [progs, secs] = await Promise.all([programs(), sections()]);
  return {
    studentNos: new Set(allUsers.filter((u) => u.student_no).map((u) => String(u.student_no).toUpperCase())), emails: new Set(allUsers.map((u) => String(u.email).toLowerCase())),
    employeeIds: new Set(allUsers.filter((u) => u.employee_id).map((u) => String(u.employee_id).toUpperCase())),
    officesByKey: new Map(offs.flatMap((o) => [[o.code.toUpperCase(), o.code], [o.name.replace(/\s+/g, '').toUpperCase(), o.code]])), defaultCollege: '',
    instructorIds: new Map(allUsers.filter((u) => u.role === 'instructor' && u.employee_id).map((u) => [String(u.employee_id).toUpperCase(), u.id])),
    colleges: [...new Set([...progs.map((p) => p.college), ...allUsers.map((u) => u.college).filter(Boolean)])],
    programsByCode: new Map(progs.map((p) => [p.code.toUpperCase(), p.college])),
    sectionKeys: new Set(secs.map((x) => secKey(x.program_code, x.year_level, x.name))),
    subjectsByCode: new Map(subs.map((x) => [x.code.toUpperCase(), x.id])),
    defaults: {},
  };
}

// Creates the programs and sections a list of student rows needs (if they do not exist yet) and returns their ids.
async function ensureStructure(items) {
  const conn = await db.getConnection();
  const progIds = new Map(), secIds = new Map();
  try {
    await conn.beginTransaction();
    for (const it of items) {
      if (!progIds.has(it.program_code)) {
        await conn.query('INSERT IGNORE INTO programs (code, name, college) VALUES (?,?,?)', [it.program_code, it.program_code, it.college]);
        const [[p]] = await conn.query('SELECT id FROM programs WHERE code = ?', [it.program_code]);
        progIds.set(it.program_code, p.id);
      }
      const k = secKey(it.program_code, it.year_level, it.section_name);
      if (!secIds.has(k)) {
        await conn.query('INSERT IGNORE INTO sections (program_id, year_level, name) VALUES (?,?,?)', [progIds.get(it.program_code), it.year_level, it.section_name]);
        const [[x]] = await conn.query('SELECT id FROM sections WHERE program_id = ? AND year_level = ? AND name = ?', [progIds.get(it.program_code), it.year_level, it.section_name]);
        secIds.set(k, x.id);
      }
    }
    await conn.commit();
    return { progIds, secIds };
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}

// New subjects come from the instructor import (the subjects an instructor handles). Existing subjects keep their title.
async function ensureSubjects(handles) {   // handles: [{subject_code, subject_title}] -> number of subjects that did not exist yet
  const byCode = new Map();
  for (const h of handles) if (h.subject_code && (!byCode.has(h.subject_code) || (!byCode.get(h.subject_code) && h.subject_title))) byCode.set(h.subject_code, h.subject_title || '');
  if (!byCode.size) return 0;
  const [r] = await db.query('INSERT IGNORE INTO subjects (code, title) VALUES ?', [[...byCode].map(([code, title]) => [code, title || code])]);
  return r.affectedRows;
}

// A student's subjects are NOT imported: they are worked out from the student's section and the subjects the instructors
// of that section handle (instructor_sections). Existing enrollments are never touched, so history stays as it was.
async function syncEnrollments(termId) {
  if (!termId) return 0;
  const [r] = await db.query(
    'INSERT IGNORE INTO enrollments (student_id, subject_id, section_id, term_id) ' +
    'SELECT DISTINCT u.id, s.id, sec.id, ? FROM instructor_sections i ' +
    'JOIN programs p ON p.code = i.program_code JOIN sections sec ON sec.program_id = p.id AND sec.year_level = i.year_level AND sec.name = i.section_name ' +
    "JOIN users u ON u.section_id = sec.id AND u.role = 'student' AND u.is_active = 1 " +
    "JOIN subjects s ON s.code = i.subject_code WHERE i.subject_code <> ''", [termId]);
  return r.affectedRows;
}
// Runs after every student import, instructor import and term change.
async function syncAcademics(termId) {
  const enrolled = await syncEnrollments(termId);
  const assigned = await syncAssignments(termId);
  return { enrolled, assigned };
}

// ----- instructors: the sections (and optionally subjects) a person handles; teaching assignments are DERIVED from them -----
// Stored by program code / year / section name (not ids) so an instructor can be imported before the students of that section exist.
async function addHandles(rows) {   // rows: [{instructor_id, program_code, year_level, section_name, subject_code}]
  if (!rows.length) return;
  await db.query('INSERT IGNORE INTO instructor_sections (instructor_id, program_code, year_level, section_name, subject_code) VALUES ?', [rows.map((r) => [r.instructor_id, r.program_code, r.year_level, r.section_name, r.subject_code || ''])]);
}
// Teaching assignment = instructor handles the section and the subject AND students of that section are enrolled in it this term.
async function syncAssignments(termId) {
  if (!termId) return 0;
  const [r] = await db.query(
    'INSERT IGNORE INTO teaching_assignments (instructor_id, subject_id, section_id, term_id) ' +
    'SELECT DISTINCT i.instructor_id, e.subject_id, e.section_id, e.term_id FROM instructor_sections i ' +
    'JOIN programs p ON p.code = i.program_code JOIN sections sec ON sec.program_id = p.id AND sec.year_level = i.year_level AND sec.name = i.section_name ' +
    'JOIN enrollments e ON e.section_id = sec.id AND e.term_id = ? JOIN subjects s ON s.id = e.subject_id ' +
    "WHERE i.subject_code = '' OR i.subject_code = s.code", [termId]);
  return r.affectedRows;
}
async function handlesOf(instructorIds) {
  if (!instructorIds.length) return new Map();
  const [r] = await db.query("SELECT instructor_id, CONCAT(program_code, ' ', year_level, section_name) AS label, subject_code FROM instructor_sections WHERE instructor_id IN (?) ORDER BY program_code, year_level, section_name, subject_code", [instructorIds]);
  const m = new Map();
  r.forEach((x) => { const t = x.label + (x.subject_code ? ' (' + x.subject_code + ')' : ''); m.set(x.instructor_id, [...(m.get(x.instructor_id) || []), t]); });
  return m;
}

// For the Users list: what each account has. Students: their enrolled subjects this term. Instructors: the subjects they handle and in which sections.
async function enrolledSubjectsOf(studentIds, termId) {   // -> Map(studentId -> ['CCIT 106 · Application Development', ...])
  const m = new Map();
  if (!studentIds.length || !termId) return m;
  const [r] = await db.query('SELECT e.student_id, s.code, s.title FROM enrollments e JOIN subjects s ON s.id = e.subject_id WHERE e.term_id = ? AND e.student_id IN (?) ORDER BY s.code', [termId, studentIds]);
  r.forEach((x) => m.set(x.student_id, [...(m.get(x.student_id) || []), x.title && x.title !== x.code ? x.code + ' · ' + x.title : x.code]));
  return m;
}
async function handledByInstructors(instructorIds) {   // -> Map(instructorId -> { sections: 'BSIT 2C, BSIT 2D', subjects: ['CCIT 106 (BSIT 2C, BSIT 2D)', ...] })
  const m = new Map();
  if (!instructorIds.length) return m;
  const [r] = await db.query('SELECT instructor_id, program_code, year_level, section_name, subject_code FROM instructor_sections WHERE instructor_id IN (?) ORDER BY subject_code, program_code, year_level, section_name', [instructorIds]);
  const tmp = new Map();
  for (const x of r) {
    const e = tmp.get(x.instructor_id) || { sections: [], subjects: new Map() };
    const sec = x.program_code + ' ' + x.year_level + x.section_name, key = x.subject_code || 'All subjects';
    if (!e.sections.includes(sec)) e.sections.push(sec);
    e.subjects.set(key, [...(e.subjects.get(key) || []), sec]);
    tmp.set(x.instructor_id, e);
  }
  tmp.forEach((e, id) => m.set(id, { sections: e.sections.join(', '), subjects: [...e.subjects].map(([k, secs]) => k + ' (' + secs.join(', ') + ')') }));
  return m;
}

// ----- enrollment (derived, never typed or imported; history is kept: rows are tied to a term and never rewritten) -----
async function enrollmentsFor(studentId, termId) {
  const [r] = await db.query(
    'SELECT e.id, e.subject_id, e.section_id, e.term_id, s.code AS subject_code, s.title, ' +
    "CONCAT(p.code, ' ', sec.year_level, sec.name) AS section_label, " +
    "GROUP_CONCAT(DISTINCT CONCAT(i.given_name, ' ', i.family_name) SEPARATOR ', ') AS instructors " +
    'FROM enrollments e JOIN subjects s ON s.id = e.subject_id JOIN sections sec ON sec.id = e.section_id JOIN programs p ON p.id = sec.program_id ' +
    'LEFT JOIN teaching_assignments t ON t.subject_id = e.subject_id AND t.section_id = e.section_id AND t.term_id = e.term_id ' +
    'LEFT JOIN users i ON i.id = t.instructor_id AND i.is_active = 1 ' +
    'WHERE e.student_id = ? AND e.term_id = ? GROUP BY e.id, e.subject_id, e.section_id, e.term_id, s.code, s.title, p.code, sec.year_level, sec.name ORDER BY s.code',
    [studentId, termId]);
  return r;
}
async function assignmentsForSubjects(termId, subjectIds) {
  if (!subjectIds.length) return [];
  const [r] = await db.query(
    'SELECT t.instructor_id, t.subject_id, t.section_id, t.term_id FROM teaching_assignments t JOIN users u ON u.id = t.instructor_id AND u.is_active = 1 WHERE t.term_id = ? AND t.subject_id IN (?)',
    [termId, subjectIds]);
  return r;
}
async function assignmentsOf(instructorId, termId) {
  const [r] = await db.query(
    "SELECT t.id, t.subject_id, t.section_id, s.code AS subject_code, s.title, CONCAT(p.code, ' ', sec.year_level, sec.name) AS section_label, sec.year_level, " +
    '(SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = t.subject_id AND e.section_id = t.section_id AND e.term_id = t.term_id) AS students ' +
    'FROM teaching_assignments t JOIN subjects s ON s.id = t.subject_id JOIN sections sec ON sec.id = t.section_id JOIN programs p ON p.id = sec.program_id ' +
    'WHERE t.instructor_id = ? AND t.term_id = ? ORDER BY s.code, sec.name', [instructorId, termId]);
  return r;
}
// Students of an instructor (only through real enrollment) with their latest clearance state.
async function studentsOfInstructor(instructorId, termId, { q = '', subject_id = 0, section_id = 0 } = {}) {
  let sql =
    "SELECT DISTINCT u.id, u.given_name, u.family_name, u.student_no, u.year_level, s.code AS subject_code, CONCAT(p.code, ' ', sec.year_level, sec.name) AS section_label, " +
    "(SELECT r.status FROM clearance_requests r WHERE r.student_id = u.id ORDER BY r.id DESC LIMIT 1) AS clearance_status, " +
    "(SELECT a.status FROM approvals a JOIN clearance_requests r ON r.id = a.request_id WHERE r.student_id = u.id AND r.status = 'in_progress' AND a.instructor_id = t.instructor_id AND a.subject_id = t.subject_id LIMIT 1) AS my_status " +
    'FROM teaching_assignments t JOIN enrollments e ON e.subject_id = t.subject_id AND e.section_id = t.section_id AND e.term_id = t.term_id ' +
    'JOIN users u ON u.id = e.student_id JOIN subjects s ON s.id = t.subject_id JOIN sections sec ON sec.id = t.section_id JOIN programs p ON p.id = sec.program_id ' +
    'WHERE t.instructor_id = ? AND t.term_id = ?';
  const p = [instructorId, termId];
  if (q) { sql += ' AND (u.given_name LIKE ? OR u.family_name LIKE ? OR u.student_no LIKE ?)'; p.push('%' + q + '%', '%' + q + '%', '%' + q + '%'); }
  if (subject_id) { sql += ' AND t.subject_id = ?'; p.push(subject_id); }
  if (section_id) { sql += ' AND t.section_id = ?'; p.push(section_id); }
  const [r] = await db.query(sql + ' ORDER BY u.family_name, u.given_name LIMIT 300', p);
  return r;
}

module.exports = { setupStatus, importContext, ensureStructure, ensureSubjects, addHandles, enrolledSubjectsOf, handledByInstructors, syncEnrollments, syncAcademics, syncAssignments, handlesOf, currentTerm, termLabel, terms, addTerm, setCurrentTerm, programs, sections, subjects,
  enrollmentsFor, assignmentsForSubjects, assignmentsOf, studentsOfInstructor };
