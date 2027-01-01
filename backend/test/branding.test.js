const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const ExcelJS = require('exceljs');
const { PDFParse } = require('pdf-parse');
const h = require('./helpers');
const { makeInitials, cleanInitials } = require('../src/config/branding');
const brandingService = require('../src/services/brandingService');
const storageService = require('../src/services/storageService');

const A = 'shopa';
const B = 'shopb';

before(h.startServer);
after(h.stopServer);
beforeEach(async () => {
  h.clock.setNow(null);
  await h.resetDb();
  await h.createUser(A, { shopName: 'Shree Tek Chand Pharma' });
  await h.createUser(B, { shopName: 'Gupta Medical Store' });
});

const put = (id, body, opts) => h.api('PUT', `/branding/user/${id}`, body, opts);
const get = (id, q = '') => h.api('GET', `/branding/user/${id}${q}`);

/** White picture with one coloured square in it, like a logo in a WhatsApp image. */
function picture({ w = 400, h: hh = 400, color = '#1D5FBF', box = { left: 100, top: 100, size: 200 }, format = 'png' } = {}) {
  return sharp({ create: { width: w, height: hh, channels: 3, background: '#ffffff' } })
    .composite([{ input: { create: { width: box.size, height: box.size, channels: 3, background: color } }, left: box.left, top: box.top }])
    .toFormat(format).toBuffer();
}

async function uploadLogo(id, buffer, crop = {}, { as = id, type = 'image/png' } = {}) {
  const form = new FormData();
  form.append('logo', new Blob([buffer], { type }), 'x.png');
  for (const [k, v] of Object.entries(crop)) form.append(k, String(v));
  const res = await fetch(`${h.baseUrlOf()}/branding/user/${id}/logo`, {
    method: 'POST', headers: { Authorization: `Bearer ${h.tokenOf(as)}` }, body: form,
  });
  return { status: res.status, body: await res.json() };
}

async function pdfText(buffer) {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  const { text, total } = await parser.getText();
  await parser.destroy();
  return { text, pages: total };
}

async function exportFile(id, type, format, filters = {}) {
  const res = await fetch(`${h.baseUrlOf()}/exports/user/${id}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${h.tokenOf(id)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, format, filters }),
  });
  return { status: res.status, name: res.headers.get('x-export-file-name'), mime: res.headers.get('content-type'), buffer: Buffer.from(await res.arrayBuffer()) };
}

const bill = (id, n = 'INV-1', product = 'Dolo 650') => h.saveBill(id, {
  invoiceNumber: n, invoiceDate: '2026-12-01', grandTotal: 100,
  items: [{ name: product, quantity: 10, rate: 10, batchNumber: 'B1', expiryDate: '12/27', itemTotal: 100 }],
});

test('initials skip common words, keep Shree, 3 letters at most', () => {
  const cases = {
    'Shree Tek Chand Pharma': 'STC', Gupta: 'G', 'Gupta Medical Store': 'G', 'Medical Store': 'MS',
    'Shri Balaji Health Care Pharmacy': 'SBH', 'M/s. Sharma & Sons Chemists': 'SS', "Rao's Medicals": 'R', 'श्री राम मेडिकल': 'श्रीरा', '': '',
  };
  for (const [name, want] of Object.entries(cases)) assert.equal(makeInitials(name), want, name);
  assert.equal(cleanInitials(' s.t-cd '), 'STC');
});

test('a shop that never set anything gets the initials logo and teal', async () => {
  const { body } = await get(A);
  assert.equal(body.branding.initials, 'STC');
  assert.equal(body.branding.logoStyle, 'circle');
  assert.equal(body.branding.themeColor, 'teal');
  await h.prisma.user.update({ where: { id: A }, data: { shopName: null } });
  const none = (await get(A)).body.branding;
  assert.equal(none.shopName, 'Pharmacy');
  assert.equal(none.initials, 'P');
  assert.equal(none.hasShopName, false);
});

test('save, and only the sent fields change; bad input is refused', async () => {
  const r = await put(A, { address: '12 Main Bazar', phone: '9876543210', drugLicence: 'DL-1', themeColor: 'navy', logoStyle: 'capsule', customInitials: 'tcp' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.branding.initials, r.body.branding.themeColor, r.body.branding.address], ['TCP', 'navy', '12 Main Bazar']);
  const r2 = await put(A, { customInitials: '' });
  assert.equal(r2.body.branding.initials, 'STC');
  assert.equal(r2.body.branding.themeColor, 'navy');
  for (const bad of [{ shopName: '  ' }, { themeColor: '#ff0000' }, { themeColor: 'constructor' }, { logoStyle: 'x' }, { logoStyle: 'upload' }, { shopName: 'x'.repeat(121) }]) {
    assert.equal((await put(A, bad)).status, 400, JSON.stringify(bad));
  }
  const me = await h.api('GET', '/auth/me', undefined, { as: A });
  assert.equal(me.body.user.branding.themeColor, 'navy');
});

test('one shop can never read, change or use another shop\'s branding', async () => {
  const up = await uploadLogo(A, await picture());
  assert.equal(up.status, 200);
  await put(A, { logoStyle: 'upload', logoPath: up.body.logoPath });

  assert.equal((await h.api('GET', `/branding/user/${A}`, undefined, { as: B })).status, 403);
  assert.equal((await put(A, { shopName: 'Hacked' }, { as: B })).status, 403);
  assert.equal((await uploadLogo(A, await picture(), {}, { as: B })).status, 403);
  assert.equal((await put(B, { logoStyle: 'upload', logoPath: up.body.logoPath })).status, 400);
  assert.equal((await h.api('GET', `/branding/user/${A}`, undefined, { as: null })).status, 401);

  const root = h.baseUrlOf().replace(/\/api$/, '');
  const file = (id) => fetch(`${root}${up.body.logoPath}?token=${h.tokenOf(id)}`);
  assert.equal((await file(A)).status, 200);
  assert.equal((await file(B)).status, 404);
  assert.equal((await fetch(`${root}${up.body.logoPath}`)).status, 401);

  const b = (await get(B)).body.branding;
  assert.deepEqual([b.shopName, b.logoPath, b.themeColor], ['Gupta Medical Store', null, 'teal']);
});

test('long WhatsApp picture: the chosen square is cut out, its colour is suggested', async () => {
  const long = await picture({ w: 600, h: 3000, color: '#2F8B1F', box: { left: 200, top: 2400, size: 150 }, format: 'jpeg' });
  const r = await uploadLogo(A, long, { x: 200 / 600, y: 2400 / 3000, size: 150 / 600 }, { type: 'image/jpeg' });
  assert.equal(r.status, 200);
  assert.equal(r.body.suggestedColor, 'green');
  const { stream, localPath } = await storageService.get(storageService.keyFromPath(r.body.logoPath));
  stream.destroy();
  const { data, info } = await sharp(localPath).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [512, 512]);
  const mid = (256 * 512 + 256) * info.channels;
  assert.ok(data[mid + 1] > 110 && data[mid] < 80, 'logo fills the middle');

  // A square reaching past the picture: that part is white
  const wide = await brandingService.cropLogo(await picture({ w: 400, h: 100, box: { left: 0, top: 0, size: 100 } }), { x: 0, y: -1.5, size: 1 });
  const px = await sharp(wide).raw().toBuffer();
  assert.deepEqual([...px.subarray(0, 3)], [255, 255, 255]);
});

test('colour suggestion: red, yellow and black logos never give a warning colour', async () => {
  const want = { '#D32F2F': 'charcoal', '#F9A825': 'charcoal', '#111111': 'charcoal', '#1D5FBF': 'blue', '#0D2F66': 'navy', '#0F6E56': 'teal', '#33AA22': 'green', '#6A1B9A': 'navy' };
  for (const [color, theme] of Object.entries(want)) assert.equal(await brandingService.suggestTheme(await picture({ color })), theme, color);
});

test('a bad logo file is refused, and a lost one does not break the PDF', async () => {
  assert.equal((await uploadLogo(A, Buffer.from('not an image'))).status, 400);
  assert.equal((await uploadLogo(A, await picture({ format: 'webp' }))).status, 400);
  assert.match((await uploadLogo(A, Buffer.alloc(2 * 1024 * 1024 + 1))).body.error, /2 MB/);
  await bill(A);
  await h.prisma.user.update({ where: { id: A }, data: { logoStyle: 'upload', logoPath: `/uploads/logos/1-${A}-logo.png` } });
  const f = await exportFile(A, 'purchases', 'pdf');
  assert.equal(f.status, 200);
  assert.match((await pdfText(f.buffer)).text, /STC/);
});

test('every PDF has the shop\'s own details and Powered by Setu, and no other shop\'s data', async () => {
  await put(A, { address: '12 Main Bazar', phone: '9876543210' });
  await bill(A);
  await bill(B, 'INV-9', 'Crocin Advance');
  const a = await exportFile(A, 'purchases', 'pdf');
  assert.match(a.name, /^Shree_Tek_Chand_Pharma_Purchases_.*\.pdf$/);
  assert.equal(a.mime, 'application/pdf');
  const { text } = await pdfText(a.buffer);
  for (const want of ['Shree Tek Chand Pharma', '12 Main Bazar', '9876543210', 'Dolo 650', 'Powered by Setu']) assert.ok(text.includes(want), want);
  for (const not of ['Gupta', 'Crocin', 'Drug Licence', 'null', 'undefined']) assert.ok(!text.includes(not), not);

  const dist = await h.prisma.distributor.findFirst({ where: { userId: A } });
  const product = await h.prisma.product.findFirst({ where: { userId: A }, include: { batches: true } });
  const batch = product.batches[0] || await h.prisma.productBatch.create({ data: { productId: product.id, batchNumber: 'B1', batchNumberNormalized: 'B1', expiryDate: new Date('2027-12-31'), quantityBase: 50 } });
  await h.prisma.productBatch.update({ where: { id: batch.id }, data: { quantityBase: 50, mrp: 77 } });
  await h.prisma.sale.create({ data: { userId: A, saleDate: new Date(), items: { create: [{ productId: product.id, productBatchId: batch.id, quantityBase: 2, pricePerBase: 3 }] } } });
  for (const [type, filters] of [['expiry', {}], ['expiry', { groupByDistributor: true }], ['sales', {}], ['ledger', { distributorId: dist.id }]]) {
    const f = await exportFile(A, type, 'pdf', filters);
    assert.equal(f.status, 200, type);
    const t = (await pdfText(f.buffer)).text;
    assert.ok(t.includes('Shree Tek Chand Pharma') && t.includes('Powered by Setu'), type);
    if (type === 'expiry') assert.ok(!t.includes('77'), 'no rupees on expiry');
  }
});

test('old return slip and old bills keep the old name, new ones get the new name', async () => {
  await bill(A);
  const dist = await h.prisma.distributor.findFirst({ where: { userId: A } });
  const product = await h.prisma.product.findFirst({ where: { userId: A } });
  const batch = await h.prisma.productBatch.create({ data: { productId: product.id, batchNumber: 'RB', batchNumberNormalized: 'RB', expiryDate: new Date('2027-12-31'), quantityBase: 50 } });
  const makeReturn = async () => (await h.api('POST', `/purchase-returns/user/${A}`, {
    distributorId: dist.id, reason: 'DAMAGED', items: [{ productId: product.id, batchId: batch.id, qtyBase: 1, qty: 1 }],
  })).body;
  const slip = async (r) => {
    const res = await h.apiRaw('GET', `/purchase-returns/user/${A}/${r.id}/pdf`);
    assert.equal(res.status, 200);
    return (await pdfText(Buffer.from(await res.arrayBuffer()))).text;
  };
  const first = await makeReturn();
  const r1 = first.purchaseReturn || first;
  assert.ok(r1.id, JSON.stringify(first));
  const before = new Date().toISOString();
  await new Promise((r) => setTimeout(r, 15));
  await put(A, { shopName: 'Naya Naam Pharma' });
  const second = await makeReturn();
  const r2 = second.purchaseReturn || second;
  assert.match(await slip(r1), /Shree Tek Chand Pharma/);
  const t2 = await slip(r2);
  assert.match(t2, /Naya Naam Pharma/);
  assert.ok(!t2.includes('Tek Chand'));
  assert.equal((await get(A, `?at=${before}`)).body.branding.shopName, 'Shree Tek Chand Pharma');
  assert.equal((await get(A)).body.branding.shopName, 'Naya Naam Pharma');
  assert.equal((await h.api('GET', `/purchase-returns/user/${A}/${r1.id}/pdf`, undefined, { as: B })).status, 403);
  assert.equal((await h.api('GET', `/purchase-returns/user/${B}/${r1.id}/pdf`)).status, 404);

  // The old profile screen (name typed there) keeps the history too
  await h.api('PUT', '/auth/me', { shopName: 'Teesra Naam' }, { as: A });
  assert.equal(await h.prisma.brandingHistory.count({ where: { userId: A } }), 3);
  await h.api('PUT', '/auth/me', { shopName: '' }, { as: A });
  assert.equal((await get(A)).body.branding.shopName, 'Teesra Naam');
});

test('purchase Excel and CSV keep column names in row 1; expiry Excel has the shop name', async () => {
  await bill(A);
  const load = async (buffer) => { const w = new ExcelJS.Workbook(); await w.xlsx.load(buffer); return w.worksheets[0]; };
  assert.equal((await load((await exportFile(A, 'purchases', 'xlsx')).buffer)).getCell('A1').value, 'Invoice No');
  assert.match((await exportFile(A, 'purchases', 'csv')).buffer.toString('utf8'), /^\uFEFF"?Invoice No/);
  const product = await h.prisma.product.findFirst({ where: { userId: A } });
  await h.prisma.productBatch.create({ data: { productId: product.id, batchNumber: '007', batchNumberNormalized: '007', expiryDate: new Date('2027-12-31'), quantityBase: 5 } });
  const sheet = await load((await exportFile(A, 'expiry', 'xlsx')).buffer);
  assert.equal(sheet.getCell('A1').value, 'Shree Tek Chand Pharma');
  assert.equal(sheet.getCell('A3').value, 'Product');
  assert.equal(sheet.getCell('A4').value, product.name);
});
