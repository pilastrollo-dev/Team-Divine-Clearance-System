// The clearance form. Two different uses, two different buttons:
//   GET /forms/:id            printable page (the browser's Print button)
//   GET /forms/:id/download   a real PDF file saved to the device ("Save to device")
// Only the student, a signatory of the request, or an admin may open either.
const { Router } = require('express');
const R = require('../lib/rules');
const Clearances = require('../models/clearances');
const Certs = require('../models/certificates');
const Payments = require('../models/payments');
const QR = require('../services/qr');
const Letters = require('../models/letters');

const router = Router();

async function load(req, res) {
  const id = Number(req.params.id) || 0;
  const user = req.session.user;
  if (!user) { res.redirect('/login'); return null; }
  if (!(await Clearances.canOpenForm(user, id))) { res.status(404).render('error', { title: 'Not found', heading: 'Not found', message: 'That clearance does not exist or you cannot open it.' }); return null; }
  const request = await Clearances.findById(id);
  const [rows, issues, extra, cert] = await Promise.all([Clearances.approvalsFor(id), Clearances.issuesFor(id), Clearances.formData(id), Certs.findByRequest(id)]);
  const charges = await Payments.chargesForRequest(id);
  const [letter, letterReviews] = await Promise.all([Letters.metaOf(id), Letters.reviewsFor(id)]);
  return { letter, letterReviews, request, rows, issues, charges, student: extra.student, signatures: extra.signatures, cert, certStatus: cert ? R.certStatus(cert) : null, verifyUrl: cert ? QR.verifyUrl(cert.token) : null };
}

router.get('/:id', async (req, res, next) => {
  try {
    const d = await load(req, res); if (!d) return;
    res.render('form', { ...d, title: d.request.reference_no, qr: d.cert ? await QR.dataUrl(d.cert.token) : null });
  } catch (e) { next(e); }
});

router.get('/:id/download', async (req, res, next) => {
  try {
    const d = await load(req, res); if (!d) return;
    let PdfForm;
    try { PdfForm = require('../services/pdfForm'); require('pdf-lib'); }
    catch (e) { return res.status(503).render('error', { title: 'PDF not available', heading: 'PDF download is not set up yet', message: 'The server needs one more package. The administrator should run "npm install" and restart the app. You can still use the Print button meanwhile.' }); }
    const fmt = (v) => (v ? new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' }).format(new Date(v)) : '-');
    const pdf = await PdfForm.build({ ...d, fmt, pesos: require('../lib/money').pesos, qrMatrix: d.cert ? QR.matrix(d.cert.token) : null });
    const file = 'Clearance-' + String(d.request.reference_no).replace(/[^A-Za-z0-9._-]/g, '_') + '.pdf';
    res.set({ 'Content-Type': 'application/pdf', 'Content-Length': pdf.length, 'Content-Disposition': 'attachment; filename="' + file + '"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).send(pdf);
  } catch (e) { next(e); }
});

module.exports = router;
