// Bulk import helpers (pure, no database): CSV parsing, row validation, and best-effort text extraction from a
// student / instructor list PDF. There is no enrollment list: a student's subjects come from their section and the
// subjects the instructors of that section handle. Nothing is saved from here: the admin always sees a preview first and the server re-validates.

const E = require('./emailGen');
const NAME = /^[\p{L}][\p{L} .'\-]{0,79}$/u;
const EMAIL = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;
const norm = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();      // "BSIT 2C" -> "BSIT2C"
const normCode = (s) => String(s || '').toUpperCase().replace(/\s+/g, ' ').trim();

function parseCsv(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  const first = s.split(/\r?\n/, 1)[0] || '';
  const delim = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  const endRow = () => { row.push(cell.trim()); cell = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; endRow(); }
    else cell += c;
  }
  if (cell !== '' || row.length) endRow();
  return rows;
}

const toCsv = (rows) => rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? '"' + String(c).replace(/"/g, '""') + '"' : c)).join(',')).join('\n');

const KINDS = {
  students: { label: 'Student accounts', header: ['given_name', 'family_name', 'student_no', 'email', 'program', 'department', 'section'], required: 7, defaultable: [4, 5, 6], firstNames: ['given_name', 'first_name', 'firstname', 'given'] },
  instructors: { label: 'Instructor accounts', header: ['given_name', 'family_name', 'employee_id', 'email', 'department', 'program', 'section', 'subjects'], required: 8, defaultable: [4, 5, 6], firstNames: ['given_name', 'first_name', 'firstname', 'given'] },
  staff: { label: 'Office staff accounts', header: ['given_name', 'family_name', 'employee_id', 'office', 'email', 'department'], required: 4, defaultable: [], firstNames: ['given_name', 'first_name', 'firstname', 'given'] },
};

// Drops a header row if present. Returns { rows, firstLine } where firstLine is the 1-based line of rows[0].
function splitHeader(kind, rows) {
  if (rows.length && KINDS[kind].firstNames.includes(String(rows[0][0]).toLowerCase())) return { rows: rows.slice(1), firstLine: 2 };
  return { rows, firstLine: 1 };
}

const ACCOUNT_KINDS = ['students', 'instructors', 'staff'];
const { COLLEGE_OFFICES } = require('./offices');   // these offices belong to one college

// ---- program / department / section helpers (programs and sections are created from student rows, never typed in by hand) ----
const PROGRAM = /^[A-Za-z0-9-]{2,20}$/;
const SUBJECT = /^[A-Z0-9 -]{2,20}$/;
const splitList = (s) => String(s || '').split(/[;|\/]/).map((x) => x.trim()).filter(Boolean);
const cleanDept = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 100);
const secKey = (code, year, name) => String(code).toUpperCase() + '|' + year + '|' + String(name).toUpperCase();

// "2C" -> {year:2, name:'C'}; "BSIT 2C" / "BSIT-2C" / "BSIT2C" -> {program:'BSIT', year:2, name:'C'}; anything else -> null
function parseSection(raw) {
  const t = String(raw || '').trim().toUpperCase();
  let m = /^([A-Z0-9-]+?)\s+(\d)([A-Z0-9]{1,10})$/.exec(t) || /^([A-Z]{2,})-?(\d)([A-Z0-9]{1,10})$/.exec(t);
  if (m) return { program: m[1], year: Number(m[2]), name: m[3] };
  m = /^(\d)([A-Z0-9]{1,10})$/.exec(t.replace(/[\s-]+/g, ''));
  return m ? { year: Number(m[1]), name: m[2] } : null;
}

// Resolves a typed department/college to the spelling already in use (case and spacing do not matter).
function resolveCollege(typed, ctx, seen) {
  const key = norm(typed);
  const known = (ctx.colleges || []).find((c) => norm(c) === key);
  if (known) return known;
  if (seen.colleges.has(key)) return seen.colleges.get(key);
  seen.colleges.set(key, cleanDept(typed));
  return cleanDept(typed);
}

// "CCIT 106" or "CCIT 106: Application Development" -> {code, title}
function parseSubject(raw) {
  const i = String(raw).indexOf(':');
  return { code: normCode(i < 0 ? raw : raw.slice(0, i)), title: i < 0 ? '' : String(raw).slice(i + 1).trim() };
}

// The subjects and sections an instructor row says they handle -> [{program_code, year_level, section_name, subject_code, subject_title}]
// Every subject is taught in every listed section ("2C; 2D" x "CCIT 106; IT 201" = four combinations).
function parseHandles(cells, ctx, seen) {
  const progs = splitList(cells[5]).map((x) => x.toUpperCase());
  if (!progs.length || progs.some((x) => !PROGRAM.test(x))) return { error: 'Program must be a code such as BSIT (several: BSIT; BSCS).' };
  const handles = [], notes = [];
  const subjects = splitList(cells[7]).map(parseSubject);
  if (!subjects.length) return { error: 'Give at least one subject, e.g. CCIT 106 (several: CCIT 106; IT 201).' };
  const bad = subjects.find((x) => !SUBJECT.test(x.code));
  if (bad) return { error: 'Subject code "' + bad.code + '" is not valid (2–20 letters or digits, e.g. CCIT 106).' };
  const badTitle = subjects.find((x) => x.title && (x.title.length < 3 || x.title.length > 120));
  if (badTitle) return { error: 'Subject title for ' + badTitle.code + ' must be 3–120 characters.' };
  const entries = splitList(cells[6]);
  if (!entries.length) return { error: 'Give at least one section, e.g. 2C or BSIT 2C.' };
  for (const en of entries) {
    const sec = parseSection(en);
    if (!sec) return { error: 'Section "' + en + '" is not valid. Write it like 2C or BSIT 2C.' };
    for (const code of sec.program ? [sec.program] : progs) for (const sub of subjects) handles.push({ program_code: code, year_level: sec.year, section_name: sec.name, subject_code: sub.code, subject_title: sub.title });
  }
  const missing = [...new Set(handles.map((x) => secKey(x.program_code, x.year_level, x.section_name)))].filter((k) => !ctx.sectionKeys.has(k) && !seen.sections.has(k));
  if (missing.length) notes.push('No students in ' + missing.map((k) => k.split('|')[0] + ' ' + k.split('|')[1] + k.split('|')[2]).join(', ') + ' yet: they are enrolled in these subjects automatically once students of that section are imported.');
  const known = ctx.subjectsByCode || new Map();
  const fresh = [];
  for (const sub of subjects) if (!known.has(sub.code) && !seen.titles.has(sub.code)) { seen.titles.set(sub.code, sub.title || sub.code); fresh.push(sub.code); }
  if (fresh.length) notes.push('New subject' + (fresh.length > 1 ? 's ' : ' ') + fresh.join(', ') + ' will be added' + (subjects.some((x) => fresh.includes(x.code) && !x.title) ? ' (without a title the code is used as the title; write CCIT 106: Title to give one).' : '.'));
  return { handles, notes };
}

function validateAccount(kind, cells, ctx, seen, out) {
  const given = cells[0].trim(), family = cells[1].trim(), idv = cells[2].trim(), idKey = idv.toUpperCase();
  const isStudent = kind === 'students', isStaff = kind === 'staff';
  const idLabel = isStudent ? 'Student number' : 'Employee ID';
  if (!NAME.test(given)) return out('error', 'First name has unsupported characters.');
  if (!NAME.test(family)) return out('error', 'Surname has unsupported characters.');
  if (!(isStudent ? /^[A-Za-z0-9-]{4,20}$/ : /^[A-Za-z0-9-]{3,20}$/).test(idv)) return out('error', idLabel + ' must be ' + (isStudent ? '4' : '3') + '–20 letters, digits or dashes.');
  if (seen.has('id:' + idKey)) return out('error', 'Duplicate ' + idLabel.toLowerCase() + ' earlier in this file.');
  seen.add('id:' + idKey);
  if (kind === 'instructors' && ctx.instructorIds && ctx.instructorIds.has(idKey)) {   // existing instructor: the account is left alone, the sections they handle are added
    const h = parseHandles(cells, ctx, seen);
    if (h.error) return out('error', h.error);
    return out('ok', 'Account already exists: it is not changed, only the sections it handles are added.' + (h.notes.length ? ' ' + h.notes.join(' ') : ''), { existing: true, instructor_id: ctx.instructorIds.get(idKey), employee_id: idv, handles: h.handles });
  }
  if ((isStudent ? ctx.studentNos : ctx.employeeIds).has(idKey)) return out('skip', 'An account with this ' + idLabel.toLowerCase() + ' already exists.');

  let office = null, college = null;
  const extra = {}, notes = [];
  if (isStaff) {
    office = ctx.officesByKey.get(norm(cells[3]));
    if (!office) return out('error', 'Unknown office "' + cells[3] + '". Use an office code such as REG or ACCT.');
    if (COLLEGE_OFFICES.includes(office)) {
      const typed = ctx.defaultCollege || cells[5];
      if (!typed) return out('error', 'Dean, Department Head and Student Council rows need the college: write it in the department column or choose it above.');
      college = resolveCollege(typed, ctx, seen);
    }
  } else {
    const dept = cells[isStudent ? 5 : 4];
    if (isStudent) {
      const code = cells[4].trim().toUpperCase();
      if (!PROGRAM.test(code)) return out('error', 'Program must be a code such as BSIT (2–20 letters or digits).');
      const sec = parseSection(cells[6]);
      if (!sec || (sec.program && sec.program !== code)) return out('error', 'Section "' + cells[6] + '" is not valid. Write it like 2C (year 2, section C).');
      college = resolveCollege(dept, ctx, seen);
      const have = ctx.programsByCode.get(code), inFile = seen.programs.get(code);
      const known = have !== undefined ? have : inFile;
      if (known !== undefined && norm(known) !== norm(college)) return out('error', 'Program ' + code + ' belongs to ' + known + ', but this row says ' + college + '.');
      if (have === undefined && inFile === undefined) { seen.programs.set(code, college); notes.push('Program ' + code + ' (' + college + ') will be created.'); }
      const sk = secKey(code, sec.year, sec.name);
      if (!ctx.sectionKeys.has(sk) && !seen.sections.has(sk)) { seen.sections.add(sk); notes.push('Section ' + code + ' ' + sec.year + sec.name + ' will be created.'); }
      Object.assign(extra, { program_code: code, year_level: sec.year, section_name: sec.name });
    } else {
      college = null;
      const h = parseHandles(cells, ctx, seen);
      if (h.error) return out('error', h.error);
      notes.push(...h.notes);
      extra.handles = h.handles;
    }
  }
  let email = String(cells[isStaff ? 4 : 3] || '').trim().toLowerCase();
  const department = isStudent ? college : isStaff ? String(cells[5] || '').trim().slice(0, 100) : cleanDept(cells[4]);
  const taken = new Set([...ctx.emails, ...[...seen].filter((x) => typeof x === 'string' && x.startsWith('em:')).map((x) => x.slice(3))]);
  const sug = E.suggest(isStudent ? 'student' : 'staff', { given_name: given, family_name: family }, taken);
  let note = '';
  if (!email) {
    if (!isStaff) return out('error', 'E-mail is required (the institutional address the person logs in with).');
    email = sug.isTaken ? sug.alternatives[0] : sug.email;
    if (!email) return out('error', 'Could not generate a free e-mail address. Type one.');
    note = ' E-mail generated from the name (not a verified mailbox).';
  } else {
    if (!EMAIL.test(email) || !email.endsWith(E.DOMAIN)) return out('error', 'E-mail must end with ' + E.DOMAIN + '.');
    if (taken.has(email)) return out('error', 'That e-mail is already used by another account.');
    if (sug.email && email !== sug.email) note = ' Note: the usual rule would give ' + sug.email + '.';
  }
  seen.add('em:' + email);
  const data = { given_name: given, family_name: family, email, department, ...extra };
  if (isStudent) { data.student_no = idv; data.college = college; } else data.employee_id = idv;
  if (isStaff) { data.office_code = office; data.college = college; }
  return out('ok', 'Will be added.' + (notes.length ? ' ' + notes.join(' ') : '') + note, data);
}

// ctx (built from the database by the caller, see models/academics.js#importContext):
//  accounts:  studentNos, employeeIds, emails (Sets) · officesByKey · defaultCollege · colleges:[names] · programsByCode:Map(code->college) · sectionKeys:Set("BSIT|2|C")
//             defaults:{program, department, section} used for blank cells (e.g. a PDF list)
//  subjectsByCode:Map(CODE->id) (subjects that already exist)
function validateRows(kind, rawRows, ctx) {
  const { rows, firstLine } = splitHeader(kind, rawRows);
  const seen = new Set();
  seen.programs = new Map(); seen.sections = new Set(); seen.colleges = new Map(); seen.titles = new Map();
  const K = KINDS[kind], need = K.required, d = ctx.defaults || {};
  const defaults = { 4: kind === 'students' ? d.program : kind === 'instructors' ? d.department : '', 5: kind === 'students' ? d.department : kind === 'instructors' ? d.program : '', 6: d.section };
  return rows.map((raw, i) => {
    const line = firstLine + i;
    const cells = raw.slice();
    const out = (status, message, data) => ({ line, cells: raw, status, message, data });
    if (ACCOUNT_KINDS.includes(kind) && kind !== 'staff') {   // a blank program / department / section may come from the defaults typed above the list
      while (cells.length < K.header.length) cells.push('');
      K.defaultable.forEach((ix) => { if (!cells[ix] && defaults[ix]) cells[ix] = String(defaults[ix]).trim(); });
    }
    const missing = K.header.slice(0, need).filter((h, ix) => !String(cells[ix] === undefined ? '' : cells[ix]).trim());
    if (missing.length) return out('error', 'Missing ' + missing.join(', ') + '. Needed columns: ' + K.header.slice(0, need).join(', ') + '.');
    return validateAccount(kind, cells, ctx, seen, out);
  });
}

const summarize = (results) => ({ ok: results.filter((r) => r.status === 'ok').length, skip: results.filter((r) => r.status === 'skip').length, error: results.filter((r) => r.status === 'error').length });

// ---- best-effort lists from PDF text (the admin must review the preview) ----
// Student list PDF lines like "Carl Anthony Acbang  2412168  caacbang@my.cspc.edu.ph" (surname = last word: review the preview).
function rowsFromPdfStudents(text) {
  const out = [], seen = new Set();
  const withMail = /^(?:\d{1,3}[.)]?\s+)?(.+?)\s+(\d{4,10})\s+([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})$/;
  const noMail = /^(?:\d{1,3}[.)]?\s+)?(.+?)\s+(\d{6,10})$/;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    const m = withMail.exec(line) || noMail.exec(line);
    if (!m || /\d/.test(m[1])) continue;
    const parts = m[1].trim().split(' ');
    if (parts.length < 2 || seen.has(m[2])) continue;
    seen.add(m[2]);
    out.push([parts.slice(0, -1).join(' '), parts[parts.length - 1], m[2], (m[3] || '').toLowerCase()]);
  }
  return out;
}

// Instructor list PDF lines like "Noel Paguio  EMP-1001  noelpaguio@my.cspc.edu.ph" (the ID must contain a digit).
function rowsFromPdfInstructors(text) {
  const out = [], seen = new Set();
  const id = '((?=[A-Za-z0-9-]*\\d)[A-Za-z0-9-]{3,20})';
  const withMail = new RegExp('^(?:\\d{1,3}[.)]?\\s+)?(.+?)\\s+' + id + '\\s+([A-Za-z0-9._%+\\-]+@[A-Za-z0-9.\\-]+\\.[A-Za-z]{2,})$');
  const noMail = new RegExp('^(?:\\d{1,3}[.)]?\\s+)?(.+?)\\s+' + id + '$');
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    const m = withMail.exec(line) || noMail.exec(line);
    if (!m || /\d/.test(m[1])) continue;
    const parts = m[1].trim().split(' ');
    if (parts.length < 2 || seen.has(m[2].toUpperCase())) continue;
    seen.add(m[2].toUpperCase());
    out.push([parts.slice(0, -1).join(' '), parts[parts.length - 1], m[2], (m[3] || '').toLowerCase(), '']);
  }
  return out;
}

const TEMPLATES = {
  students: 'given_name,family_name,student_no,email,program,department,section\nCarl Anthony,Acbang,2412168,caacbang@my.cspc.edu.ph,BSIT,CCS,2C\nAnika,Agravante,2410048,anagravante@my.cspc.edu.ph,BSIT,CCS,2D\n',
  instructors: 'given_name,family_name,employee_id,email,department,program,section,subjects\nNoel,Paguio,EMP-1001,noelpaguio@my.cspc.edu.ph,CCS,BSIT,2C; 2D,CCIT 106: Application Development; IT 201: Data Structures\nAna,Reyes,EMP-1002,anareyes@my.cspc.edu.ph,CCS,BSIT,2C,MATH 101\n',
  staff: 'given_name,family_name,employee_id,office,email,department\nRowena,Cabrera,EMP-2000,ACCT,,Accounting\nRosel,Onesa,EMP-3001,DEAN,,CCS\n',
};

module.exports = { ACCOUNT_KINDS, COLLEGE_OFFICES, rowsFromPdfInstructors, KINDS, TEMPLATES, norm, normCode, parseCsv, parseSection, secKey, toCsv, splitHeader, validateRows, summarize, rowsFromPdfStudents };
