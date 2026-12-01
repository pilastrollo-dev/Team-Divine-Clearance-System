const test = require('node:test');
const assert = require('node:assert');
const I = require('../lib/importer');
const S = require('../lib/signature');
const { renderPage } = require('../services/pdfText');

test('CSV: quotes, BOM, CRLF, semicolons and blank lines', () => {
  assert.deepStrictEqual(I.parseCsv('\uFEFFcode,title\r\n"CCIT 106","Apps, Dev ""101"""\r\n\r\nIT 201,Data\r\n'), [['code', 'title'], ['CCIT 106', 'Apps, Dev "101"'], ['IT 201', 'Data']]);
  assert.deepStrictEqual(I.parseCsv('a;b\nc;d'), [['a', 'b'], ['c', 'd']]);
  assert.strictEqual(I.toCsv([['A', 'x, "y"']]), 'A,"x, ""y"""');
});

test('there is no enrollment import: only accounts, and a student\'s subjects come from the instructor import', () => {
  assert.deepStrictEqual(Object.keys(I.KINDS), ['students', 'instructors', 'staff']);
  assert.ok(!I.TEMPLATES.enrollments);
  assert.ok(!I.KINDS.students.header.includes('subject_code'));
  assert.deepStrictEqual(I.KINDS.students.header, ['given_name', 'family_name', 'student_no', 'email', 'program', 'department', 'section']);   // id, e-mail, program, department, section: all required
  assert.strictEqual(I.KINDS.students.required, 7);
  assert.deepStrictEqual(I.KINDS.instructors.header.slice(0, I.KINDS.instructors.required), ['given_name', 'family_name', 'employee_id', 'email', 'department', 'program', 'section', 'subjects']);   // subjects are now required too
});

test('section text: 2C, BSIT 2C, BSIT-2C and BSIT2C are understood; nonsense is refused', () => {
  assert.deepStrictEqual(I.parseSection('2c'), { year: 2, name: 'C' });
  assert.deepStrictEqual(I.parseSection('BSIT 2C'), { program: 'BSIT', year: 2, name: 'C' });
  assert.deepStrictEqual(I.parseSection('bsit-2c'), { program: 'BSIT', year: 2, name: 'C' });
  assert.deepStrictEqual(I.parseSection('BSIT2C'), { program: 'BSIT', year: 2, name: 'C' });
  assert.strictEqual(I.parseSection('C'), null); assert.strictEqual(I.parseSection(''), null); assert.strictEqual(I.parseSection('second year'), null);
  assert.strictEqual(I.secKey('bsit', 2, 'c'), 'BSIT|2|C');
});

test('signature image validation: PNG/JPEG only, size and real magic bytes', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(300, 1)]).toString('base64');
  assert.ok(S.validateSignatureDataUrl('data:image/png;base64,' + png).ok);
  assert.match(S.validateSignatureDataUrl('data:image/svg+xml;base64,PHN2Zz4=').error, /PNG or JPEG/);
  assert.match(S.validateSignatureDataUrl('data:image/jpeg;base64,' + png).error, /not a real JPEG/);
  assert.match(S.validateSignatureDataUrl('data:image/png;base64,' + Buffer.alloc(300 * 1024, 1).toString('base64')).error, /too large/);
  assert.match(S.validateSignatureDataUrl('data:image/png;base64,AAAA').error, /empty/);
  assert.match(S.validateSignatureDataUrl(undefined).error, /No signature/);
  assert.ok(!S.isSafeImage('javascript:alert(1)') && !S.isSafeImage('data:image/svg+xml;base64,AAAA'));
});

test('PDF table rows: cells on one line are tab-separated, new lines start where y changes', async () => {
  const item = (str, y) => ({ str, transform: [1, 0, 0, 1, 10, y] });
  const page = { getTextContent: async () => ({ items: [item('Code', 700), item('Title', 700), item('CCIT 106', 680), item('Application Development', 680), item('3', 680), item('IT 201', 660.5), item('Data Structures', 660), item('3', 660)] }) };
  const text = await renderPage(page);
  assert.strictEqual(text, 'Code\tTitle\nCCIT 106\tApplication Development\t3\nIT 201\tData Structures\t3');
});

const sctx = () => ({ studentNos: new Set(['2400001']), emails: new Set(['masantos@my.cspc.edu.ph']), employeeIds: new Set(['EMP-1']), officesByKey: new Map([['REG', 'REG'], ['COLLEGEREGISTRAR', 'REG'], ['DEAN', 'DEAN'], ['SC', 'SC']]), defaultCollege: '',
  colleges: ['CCS'], programsByCode: new Map([['BSIT', 'CCS']]), sectionKeys: new Set(['BSIT|2|C']), defaults: {} });
const SH = 'given_name,family_name,student_no,email,program,department,section\n';

test('students: id, e-mail, program, department and section are all required; the e-mail rule mismatch is flagged, not blocked', () => {
  const csv = SH + ['Carl Anthony,Acbang,2412168,caacbang@my.cspc.edu.ph,BSIT,CCS,2C', 'Anika,Agravante,2410048,anagravante@my.cspc.edu.ph,bsit,ccs,BSIT 2D', 'Yvonne Erica,Jacob,2412852,ybjacob@my.cspc.edu.ph,BSIT,CCS,2C',
    'No,Mail,2412000,,BSIT,CCS,2C', 'No,Prog,2412001,npprog@my.cspc.edu.ph,,CCS,2C', 'No,Dept,2412002,nodept@my.cspc.edu.ph,BSIT,,2C', 'No,Sec,2412003,nosec@my.cspc.edu.ph,BSIT,CCS,'].join('\n');
  const r = I.validateRows('students', I.parseCsv(csv), sctx());
  assert.deepStrictEqual(r.map((x) => x.status), ['ok', 'ok', 'ok', 'error', 'error', 'error', 'error']);
  assert.ok(!/usual rule/.test(r[0].message) && !/usual rule/.test(r[1].message));
  assert.match(r[2].message, /usual rule would give yvjacob@my\.cspc\.edu\.ph/);
  assert.strictEqual(r[2].data.email, 'ybjacob@my.cspc.edu.ph');
  assert.match(r[3].message, /Missing email/); assert.match(r[4].message, /Missing program/); assert.match(r[5].message, /Missing department/); assert.match(r[6].message, /Missing section/);
});

test('students: the program, the department and the section are worked out from the row (and created when new)', () => {
  const r = I.validateRows('students', I.parseCsv(SH + ['Carl,Acbang,2412168,caacbang@my.cspc.edu.ph,bsit,ccs,2c', 'Ana,Bel,2412169,anbel@my.cspc.edu.ph,BSCS,College of Education,1A', 'Eve,Cruz,2412170,evcruz@my.cspc.edu.ph,BSCS,college  of education,1B',
    'Bob,Lee,2412171,bolee@my.cspc.edu.ph,BSCS,CCS,1A', 'Zed,Poe,2412172,zepoe@my.cspc.edu.ph,BSIT,CTE,2C', 'Moe,Roe,2412173,moroe@my.cspc.edu.ph,BSIT,CCS,Z9'].join('\n')), sctx());
  assert.deepStrictEqual(r.map((x) => x.status), ['ok', 'ok', 'ok', 'error', 'error', 'error']);
  assert.deepStrictEqual([r[0].data.program_code, r[0].data.college, r[0].data.department, r[0].data.year_level, r[0].data.section_name], ['BSIT', 'CCS', 'CCS', 2, 'C']);
  assert.ok(!/created/.test(r[0].message));                       // BSIT 2C already exists
  assert.match(r[1].message, /Program BSCS \(College of Education\) will be created/); assert.match(r[1].message, /Section BSCS 1A will be created/);
  assert.strictEqual(r[2].data.college, 'College of Education');   // same department, other case/spacing: one spelling is kept
  assert.ok(!/Program BSCS/.test(r[2].message) && /Section BSCS 1B will be created/.test(r[2].message));
  assert.match(r[3].message, /Program BSCS belongs to College of Education, but this row says CCS/);   // one program, two departments
  assert.match(r[4].message, /Program BSIT belongs to CCS, but this row says CTE/);
  assert.match(r[5].message, /Section "Z9" is not valid/);
});

test('students: a program/department/section typed once above the list fills the blank cells (PDF lists)', () => {
  const c = { ...sctx(), defaults: { program: 'BSIT', department: 'CCS', section: '2C' } };
  const r = I.validateRows('students', [['Carl', 'Acbang', '2412168', 'caacbang@my.cspc.edu.ph']], c);
  assert.strictEqual(r[0].status, 'ok'); assert.strictEqual(r[0].data.program_code, 'BSIT');
  assert.strictEqual(I.validateRows('students', [['Carl', 'Acbang', '2412168', 'caacbang@my.cspc.edu.ph']], sctx())[0].status, 'error');
});

test('students: duplicates, existing numbers, wrong domain and bad names are caught', () => {
  const t = ',BSIT,CCS,2C';
  const csv = [SH.trim(), 'Maria,Santos,2400002,mrsantos@my.cspc.edu.ph' + t, 'Pia Jane,Lastrollo,2400003,pilastrollo@my.cspc.edu.ph' + t, 'Juan,Cruz,2400001,jucruz@my.cspc.edu.ph' + t, 'Ana,Reyes,2400004,ana@gmail.com' + t,
    'Ana,Reyes,2400005,masantos@my.cspc.edu.ph' + t, 'Zed,Zee,2400003,zezee@my.cspc.edu.ph' + t, 'B0b,Lee,2400006,bolee@my.cspc.edu.ph' + t, 'Eve,Poe,12,evpoe@my.cspc.edu.ph' + t].join('\n').replace(/,,BSIT/g, ',BSIT');
  const r = I.validateRows('students', I.parseCsv(csv), sctx());
  assert.deepStrictEqual(r.map((x) => x.status), ['ok', 'ok', 'skip', 'error', 'error', 'error', 'error', 'error']);
  assert.match(r[3].message, /must end with @my\.cspc\.edu\.ph/);
});

test('PDF student lines: name / number / e-mail, optional row numbers, surname = last word', () => {
  const text = ['Student List', 'Name Student No. Email', 'Carl Anthony Acbang 2412168 caacbang@my.cspc.edu.ph', '2. Anika Agravante\t2410048\tanagravante@my.cspc.edu.ph',
    '3 Yvonne Erica Jacob   2412852   ybjacob@my.cspc.edu.ph', 'Mario Dizon 2411111', 'Page 1 of 1'].join('\n');
  assert.deepStrictEqual(I.rowsFromPdfStudents(text), [['Carl Anthony', 'Acbang', '2412168', 'caacbang@my.cspc.edu.ph'], ['Anika', 'Agravante', '2410048', 'anagravante@my.cspc.edu.ph'],
    ['Yvonne Erica', 'Jacob', '2412852', 'ybjacob@my.cspc.edu.ph'], ['Mario', 'Dizon', '2411111', '']]);
});

test('instructor accounts: id, e-mail, department, program, section and subjects are all required', () => {
  const H = 'given_name,family_name,employee_id,email,department,program,section,subjects\n';
  const r = I.validateRows('instructors', I.parseCsv(H + ['Noel,Paguio,EMP-1001,noelpaguio@my.cspc.edu.ph,CCS,BSIT,2C; 2D,CCIT 106; IT 201', 'Ana,Reyes,EMP-1,anareyes@my.cspc.edu.ph,CCS,BSIT,2C,', 'Bad,Id,E,badid@my.cspc.edu.ph,CCS,BSIT,2C,IT 201', 'Ted,Lim,EMP-1002,tedlim@my.cspc.edu.ph,CCS,BSIT; BSCS,2C | BSCS 1A,IT 201',
    'Sue,Ong,EMP-1003,,CCS,BSIT,2C,IT 201', 'Jo,Kim,EMP-1004,jokim@my.cspc.edu.ph,CCS,BSIT,,IT 201', 'Al,Ray,EMP-1005,alray@my.cspc.edu.ph,CCS,BSIT,2C,x', 'Mo,Lee,EMP-1006,molee@my.cspc.edu.ph,,BSIT,2C,IT 201'].join('\n')), sctx());
  assert.deepStrictEqual(r.map((x) => x.status), ['ok', 'error', 'error', 'ok', 'error', 'error', 'error', 'error']);
  assert.strictEqual(r[0].data.employee_id, 'EMP-1001'); assert.strictEqual(r[0].data.department, 'CCS');
  assert.deepStrictEqual(r[0].data.handles.map((h) => [h.program_code, h.year_level, h.section_name, h.subject_code].join('|')), ['BSIT|2|C|CCIT 106', 'BSIT|2|C|IT 201', 'BSIT|2|D|CCIT 106', 'BSIT|2|D|IT 201']);
  assert.match(r[0].message, /No students in BSIT 2D yet/);       // fine: its students are enrolled once they are imported
  assert.match(r[0].message, /New subjects CCIT 106, IT 201 will be added/);   // subjects are created from the instructor rows
  assert.match(r[1].message, /Missing subjects/);                 // a subject is required
  assert.deepStrictEqual(r[3].data.handles.map((h) => h.program_code + h.year_level + h.section_name + '/' + h.subject_code), ['BSIT2C/IT 201', 'BSCS2C/IT 201', 'BSCS1A/IT 201']);   // short entries apply to every listed program, full ones to their own
  assert.match(r[4].message, /Missing email/); assert.match(r[5].message, /Missing section/); assert.match(r[6].message, /Subject code \"X\"/); assert.match(r[7].message, /Missing department/);
});

test('instructor subjects: an optional title after a colon, known subjects are not announced as new', () => {
  const H = 'given_name,family_name,employee_id,email,department,program,section,subjects\n';
  const c = { ...sctx(), subjectsByCode: new Map([['IT 201', 2]]) };
  const r = I.validateRows('instructors', I.parseCsv(H + ['Noel,Paguio,EMP-1001,noelpaguio@my.cspc.edu.ph,CCS,BSIT,2C,\"CCIT 106: Application Development; IT 201\"', 'Ted,Lim,EMP-1002,tedlim@my.cspc.edu.ph,CCS,BSIT,2C,CCIT 106: x'].join('\n')), c);
  assert.deepStrictEqual(r.map((x) => x.status), ['ok', 'error']);
  assert.deepStrictEqual(r[0].data.handles.map((h) => [h.subject_code, h.subject_title]), [['CCIT 106', 'Application Development'], ['IT 201', '']]);
  assert.match(r[0].message, /New subject CCIT 106 will be added\./); assert.ok(!/IT 201 will be added/.test(r[0].message));
  assert.match(r[1].message, /title for CCIT 106 must be 3–120/);
});

test('instructors who already have an account: the account is left alone, only the subjects and sections they handle are added', () => {
  const H = 'given_name,family_name,employee_id,email,department,program,section,subjects\n';
  const c = { ...sctx(), instructorIds: new Map([['EMP-1', 77]]) };
  const r = I.validateRows('instructors', I.parseCsv(H + 'Ana,Reyes,emp-1,anareyes@my.cspc.edu.ph,CCS,BSIT,2C; 2D,IT 201\nAna,Reyes,EMP-1,anareyes@my.cspc.edu.ph,CCS,BSIT,,IT 201'), c);
  assert.deepStrictEqual(r.map((x) => x.status), ['ok', 'error']);
  assert.strictEqual(r[0].data.existing, true); assert.strictEqual(r[0].data.instructor_id, 77);
  assert.strictEqual(r[0].data.handles.length, 2); assert.match(r[0].message, /not changed/);
  assert.strictEqual(I.validateRows('instructors', I.parseCsv(H + 'Ana,Reyes,EMP-1,anareyes@my.cspc.edu.ph,CCS,BSIT,2C,IT 201'), sctx())[0].status, 'skip');   // unknown to the list: plain skip
});

test('staff accounts: office by code or name; Dean / Student Council rows need a college (department column or the list above)', () => {
  const rows = I.parseCsv('given_name,family_name,employee_id,office,email,department\nCorazon,Evangelista,EMP-2021,REG,,\nRosel,Onesa,EMP-3001,college registrar,,\nGreg,Almazan,EMP-3002,DEAN,,\nLia,Cruz,EMP-3004,SC,,ccs\nBob,Ray,EMP-3003,NOPE,,');
  const r = I.validateRows('staff', rows, sctx());
  assert.deepStrictEqual(r.map((x) => x.status), ['ok', 'ok', 'error', 'ok', 'error']);
  assert.strictEqual(r[0].data.office_code, 'REG');
  assert.match(r[2].message, /college/);
  assert.strictEqual(r[3].data.college, 'CCS');                 // "ccs" typed -> the spelling already in use
  const withCollege = I.validateRows('staff', rows, { ...sctx(), defaultCollege: 'College of Computer Studies' });
  assert.deepStrictEqual(withCollege.map((x) => x.status), ['ok', 'ok', 'ok', 'ok', 'error']);
  assert.strictEqual(withCollege[2].data.college, 'College of Computer Studies');
});

test('PDF instructor lines: name / employee id / optional e-mail', () => {
  const text = 'Name  Employee ID  Email\nNoel Paguio EMP-1001 noelpaguio@my.cspc.edu.ph\n2. Ana Reyes\tEMP-1002\nPage 1 of 1';
  assert.deepStrictEqual(I.rowsFromPdfInstructors(text), [['Noel', 'Paguio', 'EMP-1001', 'noelpaguio@my.cspc.edu.ph', ''], ['Ana', 'Reyes', 'EMP-1002', '', '']]);
});
