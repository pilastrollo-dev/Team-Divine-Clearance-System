// Builds the clearance form as a REAL PDF file (the "Save to device" button). The browser's Print button is separate and unchanged.
// Uses pdf-lib (pure JavaScript, no browser needed). It is loaded only when someone downloads a form, so the rest of the app never depends on it.
const fs = require('fs');
const path = require('path');

const A4 = [595.28, 841.89], M = 40;
const NAVY = [0.043, 0.122, 0.294], GREY = [0.357, 0.396, 0.47], LINE = [0.85, 0.878, 0.933], HEAD = [0.941, 0.957, 0.984];

// Standard PDF fonts only cover Windows-1252: keep what fits, map common symbols, replace the rest.
const MAP = { '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '•': '·', '…': '...', '✔': '', '✓': '', '₱': 'PHP ', '→': '->', '←': '<-', ' ': ' ' };
function clean(s) {
  return Array.from(String(s == null ? '' : s)).map((ch) => {
    if (MAP[ch] !== undefined) return MAP[ch];
    const c = ch.codePointAt(0);
    if (ch === '\n' || ch === '\t') return ' ';
    if (c < 32 || c === 127) return '';
    if (c <= 255) return ch;
    return ch.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '?');
  }).join('');
}

function dataUrlBytes(u) {
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(u || ''));
  return m ? { type: m[1], bytes: Buffer.from(m[2], 'base64') } : null;
}

// data = { request, student, rows, signatures, charges, issues, cert, certStatus, verifyUrl, qrMatrix, letter, letterReviews, fmt, pesos, logoPath }
async function build(data) {
  const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');
  const c = (a) => rgb(a[0], a[1], a[2]);
  const doc = await PDFDocument.create();
  const title = 'Clearance ' + data.request.reference_no;
  doc.setTitle(title); doc.setAuthor('CSPC Digital Clearance'); doc.setSubject('Student clearance ' + data.request.reference_no); doc.setCreator('Team Divine Digital Clearance');
  const F = await doc.embedFont(StandardFonts.Helvetica), B = await doc.embedFont(StandardFonts.HelveticaBold), I = await doc.embedFont(StandardFonts.HelveticaOblique);
  const W = A4[0] - 2 * M;
  let logo = null;
  try { logo = await doc.embedPng(fs.readFileSync(data.logoPath || path.join(__dirname, '..', 'public', 'img', 'logo.png'))); } catch (e) { /* the seal is optional */ }

  const wm = data.certStatus === 'revoked' ? 'REVOKED' : data.request.status === 'cancelled' ? 'CANCELLED' : data.request.status !== 'completed' ? 'NOT YET COMPLETED' : '';
  let page, y;
  const newPage = () => {
    page = doc.addPage(A4); y = A4[1] - M;
    if (wm) {
      const size = wm.length > 12 ? 44 : 70, w = B.widthOfTextAtSize(wm, size);
      page.drawText(wm, { x: A4[0] / 2 - (w / 2) * Math.cos(Math.PI / 5) + 14, y: A4[1] / 2 - (w / 2) * Math.sin(Math.PI / 5) - 14, size, font: B, color: rgb(0.8, 0.16, 0.1), opacity: 0.12, rotate: degrees(36) });
    }
  };
  const need = (h) => { if (y - h < M + 22) { newPage(); return true; } return false; };

  function wrap(text, font, size, width) {
    const out = [];
    for (const para of clean(text).split(/\s*\n\s*/)) {
      let line = '';
      for (const word of para.split(' ').filter(Boolean)) {
        let w = word;
        while (font.widthOfTextAtSize(w, size) > width) {   // a single very long word (a hash, a URL): split it
          let k = w.length; while (k > 1 && font.widthOfTextAtSize(w.slice(0, k), size) > width) k--;
          if (line) { out.push(line); line = ''; }
          out.push(w.slice(0, k)); w = w.slice(k);
        }
        const t = line ? line + ' ' + w : w;
        if (font.widthOfTextAtSize(t, size) <= width) line = t; else { out.push(line); line = w; }
      }
      out.push(line);
    }
    return out.length ? out : [''];
  }
  const text = (s, x, yy, size = 9, font = F, color = [0.1, 0.13, 0.2]) => page.drawText(clean(s), { x, y: yy, size, font, color: c(color) });
  const centered = (s, size, font, yy, color) => { const t = clean(s); text(t, (A4[0] - font.widthOfTextAtSize(t, size)) / 2, yy, size, font, color || NAVY); };
  function paragraph(s, size = 8.5, font = F, gap = 4, color) {
    const lines = wrap(s, font, size, W);
    for (const l of lines) { need(size + 3); y -= size + 2; text(l, M, y, size, font, color); }
    y -= gap;
  }
  function checkbox(x, yy, on) {
    page.drawRectangle({ x, y: yy - 1, width: 8, height: 8, borderColor: c(NAVY), borderWidth: 0.8 });
    if (on) { page.drawLine({ start: { x: x + 1.5, y: yy + 3 }, end: { x: x + 3.4, y: yy + 0.8 }, thickness: 1.2, color: c(NAVY) }); page.drawLine({ start: { x: x + 3.4, y: yy + 0.8 }, end: { x: x + 7, y: yy + 6.8 }, thickness: 1.2, color: c(NAVY) }); }
  }

  // generic table: cols = [{ w, head }], rows = [[cell...]] where a cell is a string or { lines:[...], fonts, image }
  function table(cols, rows, { head = true, size = 8.2, pad = 4 } = {}) {
    const total = cols.reduce((a, k) => a + k.w, 0), k = W / total, widths = cols.map((x) => x.w * k);
    const drawRow = (cells, header, labelCols) => {
      const prepared = cells.map((cell, i) => {
        const inner = widths[i] - 2 * pad, o = typeof cell === 'object' && cell ? cell : { text: cell };
        const bold = header || (labelCols && labelCols.includes(i));
        const font = o.font || (bold ? B : F);
        const lines = o.parts ? null : wrap(o.text, font, size, inner);
        let h = 0;
        if (o.parts) { o.parts = o.parts.map((p) => ({ ...p, lines: wrap(p.text, p.font || F, size, inner) })); h = o.parts.reduce((a, p) => a + p.lines.length * (size + 2), 0); }
        else h = lines.length * (size + 2);
        if (o.image) h += o.image.h + 3;
        return { o, lines, font, h: h + 2 * pad };
      });
      const rowH = Math.max(...prepared.map((p) => p.h));
      if (need(rowH)) { if (!header && head) drawRow(cols.map((x) => x.head), true); }
      const top = y;
      let x = M;
      prepared.forEach((p, i) => {
        if (header || (labelCols && labelCols.includes(i))) page.drawRectangle({ x, y: top - rowH, width: widths[i], height: rowH, color: c(HEAD) });
        page.drawRectangle({ x, y: top - rowH, width: widths[i], height: rowH, borderColor: c(LINE), borderWidth: 0.6 });
        let ty = top - pad;
        if (p.o.image) { page.drawImage(p.o.image.img, { x: x + pad, y: ty - p.o.image.h, width: p.o.image.w, height: p.o.image.h }); ty -= p.o.image.h + 3; }
        if (p.o.parts) p.o.parts.forEach((pt) => pt.lines.forEach((l) => { ty -= size + 2; text(l, x + pad, ty + 1.5, size, pt.font || F, header ? GREY : undefined); }));
        else p.lines.forEach((l) => { ty -= size + 2; text(l, x + pad, ty + 1.5, size, p.font, header || (labelCols && labelCols.includes(i)) ? GREY : undefined); });
        x += widths[i];
      });
      y = top - rowH;
    };
    return { drawRow, run(labelCols) { if (head) drawRow(cols.map((x) => x.head), true); rows.forEach((r) => drawRow(r, false, labelCols)); } };
  }

  newPage();
  // ---- heading ----
  if (logo) { const h = 54, w = h * logo.width / logo.height; page.drawImage(logo, { x: (A4[0] - w) / 2, y: y - h, width: w, height: h }); y -= h + 6; }
  centered('CAMARINES SUR POLYTECHNIC COLLEGES', 14, B, y - 10); y -= 24;
  centered('Nabua, Camarines Sur', 8.5, F, y - 2, GREY); y -= 18;
  centered('STUDENT CLEARANCE', 14, B, y - 6); y -= 16;
  page.drawLine({ start: { x: M, y: y - 2 }, end: { x: A4[0] - M, y: y - 2 }, thickness: 1.6, color: c(NAVY) });
  page.drawLine({ start: { x: M, y: y - 5 }, end: { x: A4[0] - M, y: y - 5 }, thickness: 0.6, color: c(NAVY) });
  y -= 14;

  const { request, student, rows, signatures, charges, issues } = data;
  const fmt = data.fmt || ((d) => String(d)), pesos = data.pesos || String;
  const name = [student.given_name, student.middle_name, student.family_name].filter(Boolean).join(' ');
  table([{ w: 70 }, { w: 190 }, { w: 80 }, { w: 150 }], [
    ['Name', name, 'Student no.', student.student_no],
    ['Program', student.program || '-', 'Year / Section', (student.year_level || '-') + ' / ' + (student.section_label || '-')],
    ['Term', request.semester + ' SY ' + request.academic_year, 'Request no.', request.reference_no],
    ['Submitted', fmt(request.created_at), 'Final approval', request.completed_at ? fmt(request.completed_at) : '-'],
  ], { head: false }).run([0, 2]);
  y -= 8;

  // ---- purpose ----
  const std = ['Graduation', 'Transfer', 'Leave of Absence'], other = !std.includes(request.purpose);
  need(16); y -= 11;
  text('Purpose:', M, y, 9, B); let x = M + 44;
  for (const p of std) { checkbox(x, y, request.purpose === p); text(p, x + 12, y, 9); x += 12 + F.widthOfTextAtSize(clean(p), 9) + 14; }
  checkbox(x, y, other); text('Others' + (other ? ': ' + (request.purpose_other || request.purpose) : ''), x + 12, y, 9);
  y -= 6;
  if (data.letter) {
    const reviewed = (data.letterReviews || []).length ? 'Read and approved by: ' + data.letterReviews.map((r) => r.label + ' (' + fmt(r.reviewed_at) + ')').join('; ') + '.' : 'Not yet read by any office.';
    paragraph('Excuse letter: ' + data.letter.file_name + ' attached. ' + reviewed, 8.5, F, 2);
  }
  paragraph('This is to certify that the above-named student is cleared of all property/financial obligations due to the College once every signatory below has cleared.', 8.5, F, 6);

  // ---- signatories ----
  const rowsOut = [];
  for (const a of rows) {
    const sg = signatures[a.id];
    let sigCell = { text: a.office_code === 'CASH' && a.status === 'cleared' ? 'Receipt only (no signature): ' + (a.remarks || '') : '-' };
    if (sg) {
      const parts = [{ text: sg.given_name + ' ' + sg.family_name, font: B }, { text: fmt(sg.signed_at) }, { text: 'ref ' + String(sg.signature_hash || '').slice(0, 10) }];
      sigCell = { parts };
      const im = dataUrlBytes(sg.signature_image);
      if (im) {
        try {
          const img = im.type === 'png' ? await doc.embedPng(im.bytes) : await doc.embedJpg(im.bytes);
          const s = Math.min(150 / img.width, 40 / img.height, 1.5); sigCell.image = { img, w: img.width * s, h: img.height * s };
        } catch (e) { /* an unreadable image is skipped; the signature record and hash are still printed */ }
      }
    }
    rowsOut.push([String(a.stage), a.label, a.status === 'pending' ? 'Pending' : a.status === 'on_hold' ? 'On Hold' : 'Cleared', sigCell, a.remarks || '']);
  }
  table([{ w: 34, head: 'Stage' }, { w: 120, head: 'Signatory' }, { w: 56, head: 'Status' }, { w: 170, head: 'Electronic signature' }, { w: 100, head: 'Remarks' }], rowsOut).run();

  if (charges.length) {
    y -= 10;
    table([{ w: 150, head: 'Fee' }, { w: 130, head: 'Office' }, { w: 70, head: 'Amount' }, { w: 120, head: 'Status' }],
      charges.map((ch) => [ch.description, ch.office_name, pesos(ch.amount_cents), ch.status === 'paid' ? 'Paid' + (ch.receipt_no ? ' - ' + ch.receipt_no : '') : ch.status === 'waived' ? 'Waived' : ch.status === 'pending' ? 'Waiting to be verified' : 'Unpaid'])).run();
  }
  const open = issues.filter((i) => i.status === 'open');
  y -= 6;
  if (open.length) paragraph('Unresolved compliance issues: ' + open.map((i) => i.description).join('; '), 8.5, B, 2);
  paragraph('Note: Release of credentials, e.g. diploma, TOR, honorable dismissal, certification (GWA, CAV, COG) is subject only to clearance on property and financial accountabilities with the College.', 8, I, 8);

  // ---- QR code (drawn as vector squares from the QR matrix, so it prints sharp) ----
  if (data.cert && data.qrMatrix) {
    const n = data.qrMatrix.size, box = 96, cell = box / (n + 2), textW = W - box - 14;
    const lines = [...wrap('Scan to check whether this clearance is valid, expired, revoked or already used.', F, 8, textW), ...wrap(data.verifyUrl, F, 8, textW),
      ...wrap('Status when saved: ' + String(data.certStatus).toUpperCase() + ' - valid until ' + fmt(data.cert.expires_at), B, 8, textW)];
    need(box + 6);
    const top = y;
    page.drawRectangle({ x: M, y: top - box - 4, width: box + 4, height: box + 4, borderColor: c(LINE), borderWidth: 0.6 });
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (data.qrMatrix.get(r, q)) page.drawRectangle({ x: M + 2 + (q + 1) * cell, y: top - 2 - (r + 2) * cell, width: cell + 0.15, height: cell + 0.15, color: rgb(0, 0, 0) });
    let ty = top - 10; text('Verification', M + box + 14, ty, 9, B);
    lines.forEach((l, i) => { ty -= 10.5; text(l, M + box + 14, ty, 8, i === lines.length - 1 ? B : F); });
    y = top - box - 8;
  }

  // ---- footer on every page ----
  const pages = doc.getPages(), stamp = 'Digital form - Rev. 2 layout - Saved ' + fmt(new Date());
  pages.forEach((p, i) => {
    p.drawText(clean(stamp), { x: M, y: 24, size: 7.5, font: F, color: c(GREY) });
    const t = 'Page ' + (i + 1) + ' of ' + pages.length; p.drawText(t, { x: A4[0] - M - F.widthOfTextAtSize(t, 7.5), y: 24, size: 7.5, font: F, color: c(GREY) });
  });
  return Buffer.from(await doc.save());
}

module.exports = { build, clean };
