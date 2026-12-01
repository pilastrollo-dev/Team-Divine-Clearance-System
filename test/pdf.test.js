// "Save to device" builds a real PDF. These tests need pdf-lib (npm install); without it the PDF tests are skipped, the text-cleaning test still runs.
const test = require('node:test');
const assert = require('node:assert');
const { clean } = require('../services/pdfForm');
let lib = null; try { lib = require('pdf-lib'); } catch (e) { /* not installed */ }

test('PDF text: characters the standard PDF fonts cannot draw are mapped, never crash the download', () => {
  assert.strictEqual(clean('Ordoñez – “ok” ✔ ₱50'), 'Ordoñez - "ok"  PHP 50');
  assert.strictEqual(clean('a\nb\tc'), 'a b c');
  assert.strictEqual(clean('日本'), '??');
  assert.strictEqual(clean(null), '');
});

const P = require('../services/pdfForm');
const mk = (i, o) => ({ id: i, stage: 1, label: 'Office ' + i, status: 'cleared', remarks: '', ...o });
const data = (o = {}) => {
  const rows = Array.from({ length: 30 }, (_, i) => mk(i + 1, {}));
  const signatures = Object.fromEntries(rows.map((r) => [r.id, { given_name: 'Rosel', family_name: 'Onesa', signed_at: new Date(), signature_hash: 'a'.repeat(64), signature_image: null }]));
  return { request: { reference_no: 'CLR-2026-000001', status: 'completed', purpose: 'Graduation', semester: '1st Sem', academic_year: '2026-2027', created_at: new Date(), completed_at: new Date() },
    student: { given_name: 'Pia', middle_name: '', family_name: 'Lastrollo', student_no: '2022-0001', program: 'BSIT', year_level: 2, section_label: 'BSIT 2C' },
    rows, signatures, charges: [{ description: 'Documentary fee', office_name: 'Registrar', amount_cents: 5000, status: 'paid', receipt_no: 'OR-1' }], issues: [],
    cert: { expires_at: new Date() }, certStatus: 'valid', verifyUrl: 'http://localhost:3001/verify/x', qrMatrix: { size: 21, get: (r, c) => (r + c) % 2 === 0 },
    letter: null, letterReviews: [], fmt: (d) => String(new Date(d).toISOString()), pesos: (c) => 'P' + c / 100, ...o };
};

test('Save to device: a real, multi-page PDF file with the form content', { skip: !lib }, async () => {
  const buf = await P.build(data());
  assert.ok(Buffer.isBuffer(buf) && buf.length > 2000);
  assert.strictEqual(buf.subarray(0, 5).toString(), '%PDF-');
  const doc = await lib.PDFDocument.load(buf);
  assert.ok(doc.getPageCount() >= 2, 'a long signatory list continues on a second page');
  assert.match(doc.getTitle(), /CLR-2026-000001/);
});

test('Save to device: unfinished, cancelled and revoked forms still build (watermarked); bad signature images are skipped', { skip: !lib }, async () => {
  const d = data();
  for (const o of [{ request: { ...d.request, status: 'in_progress', completed_at: null }, cert: null, qrMatrix: null }, { request: { ...d.request, status: 'cancelled' } }, { certStatus: 'revoked' }]) {
    const buf = await P.build(data(o));
    assert.strictEqual(buf.subarray(0, 5).toString(), '%PDF-');
  }
  const bad = data(); bad.signatures[1].signature_image = 'data:image/png;base64,' + Buffer.alloc(300, 1).toString('base64');   // not a decodable image
  assert.strictEqual((await P.build(bad)).subarray(0, 5).toString(), '%PDF-');
  const odd = data({ student: { ...d.student, given_name: 'Ñoño “Zed” 日本' }, rows: [mk(1, { label: 'Very'.repeat(60) + ' long label' })] });
  assert.strictEqual((await P.build(odd)).subarray(0, 5).toString(), '%PDF-');
});
