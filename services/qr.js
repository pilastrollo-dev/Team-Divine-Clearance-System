const QRCode = require('qrcode');
const cfg = require('../config');

const verifyUrl = (token) => cfg.APP_URL + '/verify/' + token;
const dataUrl = (token) => QRCode.toDataURL(verifyUrl(token), { width: 280, margin: 1, errorCorrectionLevel: 'M' });

// The QR code as a square matrix of dark/light cells (the PDF draws it as vector squares).
const matrix = (token) => QRCode.create(verifyUrl(token), { errorCorrectionLevel: 'M' }).modules;

module.exports = { verifyUrl, dataUrl, matrix };
