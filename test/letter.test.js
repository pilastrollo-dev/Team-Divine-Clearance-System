const test = require('node:test');
const assert = require('node:assert');
const { parseLetter, cleanName, MAX_BYTES } = require('../lib/letter');

const pdf = (extra = 200) => 'data:application/pdf;base64,' + Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(extra, 0x20)]).toString('base64');

test('a real PDF is accepted and the name is cleaned', () => {
  const r = parseLetter(pdf(), 'C:\\fakepath\\My Letter!.pdf');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.name, 'My Letter.pdf');
  assert.ok(r.size > 100);
});
test('missing, non-PDF and fake PDFs are refused', () => {
  assert.strictEqual(parseLetter('', 'a.pdf').ok, false);
  assert.strictEqual(parseLetter(undefined, 'a.pdf').ok, false);
  assert.strictEqual(parseLetter('data:image/png;base64,AAAA', 'a.pdf').ok, false);
  assert.strictEqual(parseLetter('data:text/html;base64,' + Buffer.from('<script>alert(1)</script>'.repeat(10)).toString('base64'), 'a.pdf').ok, false);
  const fake = 'data:application/pdf;base64,' + Buffer.from('<html>not a pdf</html>'.repeat(10)).toString('base64');
  assert.match(parseLetter(fake, 'a.pdf').error, /not a real PDF/);
});
test('files over 2 MB are refused', () => {
  const r = parseLetter(pdf(MAX_BYTES + 10), 'big.pdf');
  assert.strictEqual(r.ok, false); assert.match(r.error, /too large/);
});
test('file names are made safe', () => {
  assert.strictEqual(cleanName('../../etc/passwd'), 'passwd.pdf');
  assert.strictEqual(cleanName(''), 'excuse-letter.pdf');
  assert.strictEqual(cleanName('<b>x</b>.pdf'), 'b.pdf');
  assert.ok(cleanName('a'.repeat(300)).length <= 94);
});
