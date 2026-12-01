// Admin: academic structure, enrollment, teaching assignments, clearance purposes and required signatories.
const { Router } = require('express');
const Users = require('../models/users');
const Mailer = require('../services/mailer');
const Academics = require('../models/academics');
const Purposes = require('../models/purposes');
const Audit = require('../models/audit');
const Notify = require('../models/notifications');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const I = require('../lib/importer');
const { pdfToText } = require('../services/pdfText');

const router = Router();
const num = (v) => Number(v) || 0;
const str = (v, n = 120) => String(v || '').trim().slice(0, n);
const nf = (res, m = 'That record does not exist.') => res.status(404).render('error', { title: 'Not found', heading: 'Not found', message: m });
const isDup = (e) => e && e.code === 'ER_DUP_ENTRY';
const audit = (req, action, entity, details) => Audit.write({ actor: req.session.user, action, entity, details, ip: req.ip });

// ---------- academic terms; programs and sections are listed here but created by the student import ----------
async function page(res, status, form = '', errors = {}, old = {}) {
  const [terms, programs, sections] = await Promise.all([Academics.terms(), Academics.programs(), Academics.sections()]);
  res.status(status).render('admin/academics', { title: 'Academics', terms, programs, sections, form, errors, old });
}
router.get('/academics', (req, res, next) => page(res, 200).catch(next));

router.post('/academics/terms', async (req, res, next) => {
  try {
    const o = { academic_year: str(req.body.academic_year, 9), semester: str(req.body.semester, 8) }, e = {};
    const m = /^(\d{4})-(\d{4})$/.exec(o.academic_year);
    if (!m || Number(m[2]) !== Number(m[1]) + 1) e.academic_year = 'Use the form 2026-2027.';
    if (!['1st Sem', '2nd Sem', 'Summer'].includes(o.semester)) e.semester = 'Choose the semester.';
    if (Object.keys(e).length) return page(res, 422, 'term', e, o);
    try { await Academics.addTerm(o.academic_year, o.semester); } catch (x) { if (isDup(x)) return page(res, 422, 'term', { academic_year: 'That term already exists.' }, o); throw x; }
    await audit(req, 'term_added', 'term', o.semester + ' ' + o.academic_year);
    req.session.flash = 'Term added.'; res.redirect(303, '/admin/academics');
  } catch (e) { next(e); }
});
router.post('/academics/terms/:id/current', async (req, res, next) => {
  try { await Academics.setCurrentTerm(num(req.params.id)); await audit(req, 'term_current', 'term', String(req.params.id)); req.session.flash = 'Current term updated.'; res.redirect(303, '/admin/academics'); } catch (e) { next(e); }
});

// ---------- a student's enrolled subjects (read-only: worked out from the student's section and the subjects its instructors handle) ----------
async function loadPerson(req, res, role) {
  const u = await Users.findById(num(req.params.id));
  if (!u || u.role !== role) { nf(res, 'That ' + role + ' does not exist.'); return null; }
  return u;
}
router.get('/users/:id/enrollment', async (req, res, next) => {
  try {
    const u = await loadPerson(req, res, 'student'); if (!u) return;
    const term = await Academics.currentTerm();
    res.render('admin/enrollment', { title: 'Enrollment', person: u, currentTerm: term, items: term ? await Academics.enrollmentsFor(u.id, term.id) : [] });
  } catch (e) { next(e); }
});

// ---------- purposes & required signatories ----------
async function purposesPage(res, status, errPurpose = 0, errors = {}, oldP = null, newErr = null) {
  const [purposes, sigs, offices] = await Promise.all([Purposes.list(), Purposes.allSignatories(), Purposes.offices()]);
  const view = purposes.map((p) => {
    const stages = {}; sigs.filter((s) => s.purpose_id === p.id).forEach((s) => { stages[s.office_code] = s.stage; });
    return errPurpose === p.id && oldP ? { ...p, ...oldP.fields, stages: oldP.stages } : { ...p, stages };
  });
  res.status(status).render('admin/purposes', { title: 'Clearance purposes', purposes: view, offices, errPurpose, errors, newErr });
}
router.get('/purposes', (req, res, next) => purposesPage(res, 200).catch(next));

function readPurpose(b, offices) {
  const fields = { name: str(b.name, 60), requires_explanation: b.requires_explanation === '1' ? 1 : 0, requires_letter: b.requires_letter === '1' ? 1 : 0, is_active: b.is_active === '1' ? 1 : 0,
    instructor_stage: str(b.instructor_stage, 2), deadline_days: str(b.deadline_days, 3) };
  const stages = {}, e = {};
  offices.filter((o) => o.is_active).forEach((o) => { const v = str(b['stage_' + o.code], 2); if (v !== '') stages[o.code] = v; });
  if (fields.name.length < 2) e.name = 'Enter a name.';
  if (fields.instructor_stage !== '' && !/^[1-9]$/.test(fields.instructor_stage)) e.instructor_stage = 'Stage must be 1–9, or blank.';
  if (fields.deadline_days !== '' && !/^\d{1,3}$/.test(fields.deadline_days)) e.deadline_days = 'Enter days or leave blank.';
  for (const [c, v] of Object.entries(stages)) if (!/^[1-9]$/.test(v)) e['stage_' + c] = 'Stage must be 1–9, or blank.';
  if (!Object.keys(stages).length && fields.instructor_stage === '') e.signatories = 'Require at least one office or the instructors.';
  return { fields, stages, errors: e };
}
const toDb = (r) => ({ name: r.fields.name, requires_explanation: r.fields.requires_explanation, requires_letter: r.fields.requires_letter, is_active: r.fields.is_active, instructor_stage: r.fields.instructor_stage === '' ? null : Number(r.fields.instructor_stage), deadline_days: r.fields.deadline_days === '' ? null : Number(r.fields.deadline_days) });

router.post('/purposes', async (req, res, next) => {
  try {
    const name = str(req.body.name, 60);
    if (name.length < 2) return purposesPage(res, 422, 0, {}, null, { name, error: 'Enter a name for the new purpose.' });
    try { await Purposes.create({ name, requires_explanation: req.body.requires_explanation === '1', requires_letter: req.body.requires_letter === '1', instructor_stage: 1, deadline_days: 30 }); }
    catch (x) { if (isDup(x)) return purposesPage(res, 422, 0, {}, null, { name, error: 'That purpose already exists.' }); throw x; }
    await audit(req, 'purpose_added', 'purpose', name);
    req.session.flash = 'Purpose added. Now choose its required signatories below.'; res.redirect(303, '/admin/purposes');
  } catch (e) { next(e); }
});
router.post('/purposes/:id', async (req, res, next) => {
  try {
    const id = num(req.params.id);
    if (!(await Purposes.find(id))) return nf(res);
    const offices = await Purposes.offices();
    const r = readPurpose(req.body, offices);
    if (Object.keys(r.errors).length) return purposesPage(res, 422, id, r.errors, r);
    const stages = Object.fromEntries(Object.entries(r.stages).map(([c, v]) => [c, Number(v)]));
    try { await Purposes.save(id, toDb(r), stages); } catch (x) { if (isDup(x)) return purposesPage(res, 422, id, { name: 'Another purpose already uses that name.' }, r); throw x; }
    await audit(req, 'purpose_saved', 'purpose', r.fields.name + ' ' + JSON.stringify(stages));
    req.session.flash = 'Saved. New requests use this configuration; existing requests are unchanged.'; res.redirect(303, '/admin/purposes');
  } catch (e) { next(e); }
});
router.post('/offices', async (req, res, next) => {
  try {
    const code = str(req.body.code, 10).toUpperCase(), name = str(req.body.name, 120);
    if (!/^[A-Z]{2,10}$/.test(code) || code === 'INSTRUCTOR' || name.length < 3) return purposesPage(res, 422, 0, {}, null, { code, name, error: 'Use a 2–10 letter code (not INSTRUCTOR) and a name.' });
    try { await Purposes.addOffice(code, name); } catch (x) { if (isDup(x)) return purposesPage(res, 422, 0, {}, null, { code, name, error: 'That office code already exists.' }); throw x; }
    await audit(req, 'office_added', 'office', code);
    req.session.flash = 'Office added. Create a staff account with this office, then require it on a purpose.'; res.redirect(303, '/admin/purposes');
  } catch (e) { next(e); }
});

// ---------- bulk import: student, instructor and office-staff accounts (CSV; PDF for student and instructor lists) ----------
// Accounts are created IMMEDIATELY on upload, with one-time temporary passwords, unless the admin ticks "show me a preview first".
// Programs, sections and departments come from the student rows; subjects come from the instructor rows. There is NO enrollment list:
// a student is enrolled in the subjects the instructors of the student's section handle, and each instructor's teaching assignments
// follow from the same data. Nothing of that is typed in by hand.
const KIND_KEYS = Object.keys(I.KINDS);
const PDF_KINDS = ['students', 'instructors'];
const ACCOUNT = {
  students: { role: 'student', noun: 'student', idLabel: 'Student no.' },
  instructors: { role: 'instructor', noun: 'instructor', idLabel: 'Employee ID' },
  staff: { role: 'staff', noun: 'office staff', idLabel: 'Employee ID' },
};
const tempPassword = () => crypto.randomBytes(9).toString('base64url') + '#Aa1';

async function importPage(res, status, ctx = {}) {
  const colleges = (await Academics.importContext()).colleges;
  res.status(status).render('admin/import', { title: 'Bulk import', kinds: I.KINDS, kind: 'students', preview: false, text: '', results: null, summary: null, info: '', error: '', errors: {},
    college: '', colleges, defaults: { program: '', department: '', section: '' }, ...ctx });
}

router.get('/import', (req, res, next) => importPage(res, 200, { kind: KIND_KEYS.includes(req.query.kind) ? req.query.kind : 'students' }).catch(next));
router.get('/import/template/:kind', (req, res) => {
  if (!I.TEMPLATES[req.params.kind]) return nf(res);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + req.params.kind + '-template.csv"' }).send(I.TEMPLATES[req.params.kind]);
});

const readDefaults = (b) => ({ program: str(b.default_program, 20), department: str(b.default_department, 100), section: str(b.default_section, 40) });

async function validateUpload(kind, text, term, extra = {}) {
  const ctx = await Academics.importContext();
  ctx.defaultCollege = extra.college || '';
  ctx.defaults = extra.defaults || {};
  const results = I.validateRows(kind, I.parseCsv(text), ctx);
  return { results, summary: I.summarize(results) };
}

// Creates the accounts at once and shows the one-time temporary passwords.
async function createAccounts(req, res, { kind, text, base, term, info = '' }) {
  const cfg = ACCOUNT[kind];
  const v = await validateUpload(kind, text, term, { college: base.college, defaults: base.defaults });   // always re-validated on the server
  const ok = v.results.filter((r) => r.status === 'ok');
  if (!ok.length) return importPage(res, 422, { ...base, text, ...v, error: 'No new ' + cfg.noun + ' accounts to create. See the rows below (existing accounts and errors are skipped).' });
  if (ok.length > 500) return importPage(res, 422, { ...base, text, ...v, error: 'Import at most 500 accounts at a time.' });
  const created = [];
  const existing = ok.filter((r) => r.data.existing).map((r) => r.data);   // instructors who already have an account: only their sections are added
  for (const r of ok.filter((x) => !x.data.existing)) { const pw = tempPassword(); created.push({ ...r.data, note: r.message.replace('Will be added.', '').trim(), password: pw, hash: await bcrypt.hash(pw, 10) }); }
  let ids, newPrograms = 0, newSections = 0, newSubjects = 0, enrolled = 0;
  try {
    let ensured = null;
    if (kind === 'students') {   // programs and sections that do not exist yet are created from the students' own rows
      const before = await Academics.importContext();
      newPrograms = new Set(created.filter((c) => !before.programsByCode.has(c.program_code)).map((c) => c.program_code)).size;
      newSections = new Set(created.map((c) => I.secKey(c.program_code, c.year_level, c.section_name)).filter((k) => !before.sectionKeys.has(k))).size;
      ensured = await Academics.ensureStructure(created);
    }
    ids = created.length ? await Users.createMany(created.map((c) => ({
      role: cfg.role, given_name: c.given_name, middle_name: null, family_name: c.family_name, email: c.email,
      student_no: kind === 'students' ? c.student_no : null, employee_id: kind === 'students' ? null : c.employee_id, department: c.department || null,
      program_id: ensured ? ensured.progIds.get(c.program_code) : null, section_id: ensured ? ensured.secIds.get(I.secKey(c.program_code, c.year_level, c.section_name)) : null, year_level: kind === 'students' ? c.year_level : null,
      college: kind === 'students' || kind === 'staff' ? c.college || null : null,
      office_code: kind === 'staff' ? c.office_code : null, password_hash: c.hash }))) : [];
    if (kind === 'instructors') {   // which subjects they handle in which sections; subjects are created, students of those sections are enrolled
      const handles = [...created.flatMap((c, i) => c.handles.map((h) => ({ ...h, instructor_id: ids[i] }))), ...existing.flatMap((c) => c.handles.map((h) => ({ ...h, instructor_id: c.instructor_id })))];
      newSubjects = await Academics.ensureSubjects(handles);
      await Academics.addHandles(handles);
    }
    if (term && kind !== 'staff') ({ enrolled } = await Academics.syncAcademics(term.id));   // new students get the subjects of their section; new instructors get their teaching assignments
  } catch (x) {
    if (isDup(x)) return importPage(res, 422, { ...base, text, error: 'Someone added some of these accounts a moment ago. Nothing was created; upload again.' });
    throw x;
  }
  for (const id of ids) await Notify.add(id, 'Welcome to CSPC Digital Clearance', 'Your account was created. Log in with your institutional email and change your temporary password.');
  let mailed = null;   // e-mail each person's temporary password when e-mail is set up; rows that fail keep the on-screen password
  if (Mailer.enabled()) {
    const rs = await Mailer.sendTempPasswords(created.map((c) => ({ to: c.email, name: c.given_name, password: c.password })));
    created.forEach((c, i) => { c.mailSent = rs[i].ok; c.mailError = rs[i].error || ''; });
    mailed = { sent: rs.filter((r) => r.ok).length, failed: rs.filter((r) => !r.ok).length };
  }
  const problems = v.results.filter((r) => r.status !== 'ok').map((r) => ({ line: r.line, cells: r.cells, status: r.status, message: r.message }));
  await audit(req, 'bulk_import', kind, created.length + ' created' + (existing.length ? ', sections added to ' + existing.length + ' existing instructor(s)' : '') + (kind === 'students' ? ' (' + newPrograms + ' new program(s), ' + newSections + ' new section(s))' : '') + (kind === 'instructors' ? ' (' + newSubjects + ' new subject(s))' : '') + (kind !== 'staff' ? ', ' + enrolled + ' subject enrollment(s) added automatically' : '') + (mailed ? ' (' + mailed.sent + ' temporary passwords e-mailed, ' + mailed.failed + ' not sent)' : '') + ', ' + v.summary.skip + ' skipped, ' + v.summary.error + ' with errors');
  res.set('Cache-Control', 'no-store');   // temporary passwords are shown once and never stored in readable form
  return res.status(201).render('admin/import_done', { title: 'Accounts created', kind, noun: cfg.noun, idLabel: cfg.idLabel, created, existingCount: existing.length, newPrograms, newSections, newSubjects, enrolled, noTerm: !term, problems, info, mailed });
}

const readBase = (b, kind) => ({ kind, college: str(b.college, 100), defaults: readDefaults(b), preview: b.preview === '1' });

router.post('/import/check', async (req, res, next) => {
  try {
    const kind = KIND_KEYS.includes(req.body.kind) ? req.body.kind : 'students';
    let text = String(req.body.csv_text || '').slice(0, 2000000), info = '';
    const base = readBase(req.body, kind);
    const term = await Academics.currentTerm();
    if (req.body.pdf_base64) {
      if (!PDF_KINDS.includes(kind)) return await importPage(res, 422, { ...base, text, error: 'PDF reading is available for student and instructor lists. Use the CSV template for the others.' });
      let pdfText;
      try { pdfText = await pdfToText(req.body.pdf_base64); } catch (x) { return await importPage(res, 422, { ...base, text, error: x.message }); }
      const rows = (kind === 'students' ? I.rowsFromPdfStudents(pdfText) : I.rowsFromPdfInstructors(pdfText)).map((r) => { const c = r.slice(0, I.KINDS[kind].header.length); while (c.length < I.KINDS[kind].header.length) c.push(''); return c; });
      if (!rows.length) return await importPage(res, 422, { ...base, text, error: 'No name lines were found. The PDF may be a scan (pictures of text) or laid out differently. Use the CSV template instead.' });
      text = I.toCsv([I.KINDS[kind].header, ...rows]);
      info = 'Read ' + rows.length + ' line(s) from the PDF. The surname is taken as the last word of each name: fix any wrong name later under Users → Edit. A PDF has no program, department or section, so type them in the boxes above for the whole list.';
    }
    if (!text.trim()) return await importPage(res, 422, { ...base, text, error: 'Choose a file or paste the rows first.' });
    if (!base.preview) return await createAccounts(req, res, { kind, text, base, term, info });   // automatic: no confirmation step
    const v = await validateUpload(kind, text, term, { college: base.college, defaults: base.defaults });
    if (!v.results.length) return await importPage(res, 422, { ...base, text, error: 'No data rows were found.' });
    await importPage(res, 200, { ...base, text, info, ...v });
  } catch (e) { next(e); }
});

router.post('/import/commit', async (req, res, next) => {
  try {
    const kind = KIND_KEYS.includes(req.body.kind) ? req.body.kind : 'students';
    const text = String(req.body.csv_text || '').slice(0, 2000000);
    await createAccounts(req, res, { kind, text, base: readBase(req.body, kind), term: await Academics.currentTerm() });
  } catch (e) { next(e); }
});

module.exports = router;
