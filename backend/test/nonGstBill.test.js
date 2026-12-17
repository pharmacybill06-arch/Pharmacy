/**
 * "Bina GST ka bill" — the user's acceptance tests, end to end over HTTP.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const h = require('./helpers');
const exportService = require('../src/services/exportService');

const USER = 'user_kb';
let bhupinder;
let kbId;

async function ledger() {
  return (await h.api('GET', `/ledger/distributor/${bhupinder}`)).body;
}


async function purchaseWorkbook() {
  const { buffer } = await exportService.generateExport(USER, 'purchases', {}, 'xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheetRows = (name) => {
    const ws = wb.getWorksheet(name);
    const header = ws.getRow(1).values.slice(1);
    const rows = [];
    ws.eachRow((row, i) => {
      if (i === 1) return;
      const o = {};
      row.values.slice(1).forEach((v, idx) => { o[header[idx]] = v; });
      rows.push(o);
    });
    return rows;
  };
  return { items: sheetRows('Purchase Items'), gst: sheetRows('GST Summary') };
}

test.before(async () => {
  await h.startServer();
  await h.resetDb();
  await h.createUser(USER);
  h.clock.setNow(h.istInstant('2026-12-17T11:00:00')); // today = 17-12-2026 IST
  bhupinder = (await h.prisma.distributor.create({ data: { userId: USER, name: 'Bhupinder Pharma' } })).id;
});
test.after(h.stopServer);

test('₹10,000 Bina GST bill on 17-12-2026 without number -> KB-001, outstanding +₹10,000, no stock', async () => {
  const before = (await ledger()).distributor.outstanding;
  const productsBefore = await h.prisma.productBatch.count();

  const r = await h.api('POST', `/bills/user/${USER}/non-gst`, {
    distributorId: bhupinder, amount: 10000, invoiceDate: '17-12-2026', nonGstReason: 'SUPPLIER_UNREGISTERED',
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.bill.invoiceNumber, 'KB-001');
  assert.equal(r.body.bill.isNonGst, true);
  kbId = r.body.bill.id;

  const l = await ledger();
  assert.equal(l.distributor.outstanding, before + 10000);
  const bill = l.bills.find((b) => b.id === kbId);
  assert.equal(bill.status, 'unpaid');
  assert.equal(bill.needsDetails, false, 'never "details baaki"');
  const row = l.ledgerRows.find((x) => x.billId === kbId);
  assert.equal(row.tag, 'Bina GST');
  assert.match(row.particulars, /Bina GST bill KB-001/);

  assert.equal(await h.prisma.billItem.count({ where: { billId: kbId } }), 0);
  assert.equal(await h.prisma.productBatch.count(), productsBefore, 'no stock goes in');

  const nd = await h.api('GET', `/bills/user/${USER}/needs-details`);
  assert.ok(!JSON.stringify(nd.body).includes(kbId), 'not counted in details baaki');
});

test('Rules: amount + date + reason required, same date rules, other shop blocked', async () => {
  let r = await h.api('POST', `/bills/user/${USER}/non-gst`, { distributorId: bhupinder, invoiceDate: '17-12-2026', nonGstReason: 'ESTIMATE' });
  assert.equal(r.status, 400);
  r = await h.api('POST', `/bills/user/${USER}/non-gst`, { distributorId: bhupinder, amount: 50, nonGstReason: 'ESTIMATE' });
  assert.equal(r.body.code, 'INVALID_BILL_DETAILS');
  r = await h.api('POST', `/bills/user/${USER}/non-gst`, { distributorId: bhupinder, amount: 50, invoiceDate: '18-12-2026', nonGstReason: 'ESTIMATE' });
  assert.equal(r.status, 400);
  assert.equal(r.body.errors[0].code, 'FUTURE_INVOICE_DATE');
  r = await h.api('POST', `/bills/user/${USER}/non-gst`, { distributorId: bhupinder, amount: 50, invoiceDate: '17-12-2026', nonGstReason: 'XYZ' });
  assert.equal(r.body.code, 'INVALID_REASON');
  r = await h.api('POST', `/bills/user/${USER}/non-gst`, { distributorId: bhupinder, amount: 50, invoiceDate: '01-01-2025', nonGstReason: 'ESTIMATE' });
  assert.equal(r.status, 422, 'old date needs a confirm like every bill');

  // A second shop's distributor id is not reachable
  await h.createUser('user_other');
  r = await h.api('POST', `/bills/user/user_other/non-gst`, { distributorId: bhupinder, amount: 50, invoiceDate: '17-12-2026', nonGstReason: 'ESTIMATE' });
  assert.ok([403, 404].includes(r.status), String(r.status));
});

test('₹10,000 payment on 20-12-2026 goes on the bill -> Paid, ledger shows both with running balance', async () => {
  h.clock.setNow(h.istInstant('2026-12-20T11:00:00'));
  const r = await h.api('POST', `/ledger/user/${USER}/distributor/${bhupinder}/payments`, {
    amount: 10000, paymentDate: '2026-12-20', mode: 'cash',
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const allocs = r.body.payment.allocations;
  assert.equal(allocs.length, 1);
  assert.equal(allocs[0].billId, kbId);
  assert.equal(allocs[0].allocatedAmount, 10000);

  const l = await ledger();
  assert.equal(l.bills.find((b) => b.id === kbId).status, 'paid');
  assert.equal(l.distributor.outstanding, 0);
  const billRow = l.ledgerRows.find((x) => x.billId === kbId);
  const payRow = l.ledgerRows.find((x) => x.paymentId);
  assert.equal(billRow.runningBalance, 10000);
  assert.equal(payRow.credit, 10000);
  assert.equal(payRow.runningBalance, 0);
  assert.ok(l.ledgerRows.indexOf(billRow) < l.ledgerRows.indexOf(payRow));
});

test('A pakka bill upload still works exactly as before (items, stock, GST summary)', async () => {
  const r = await h.saveBill(USER, {
    distributor: 'Bhalla Medical',
    invoiceNumber: 'TS1001',
    invoiceDate: '19-12-2026',
    grandTotal: 1180,
    items: [{ name: 'Paracetamol 500', batchNumber: 'B1', expiryDate: '12/28', quantity: 10, rate: 100, itemTotal: 1000, gstPercent: 18 }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const bill = await h.prisma.bill.findFirst({ where: { invoiceNumber: 'TS1001' }, include: { items: true } });
  assert.equal(bill.isNonGst, false);
  assert.equal(bill.items.length, 1);
  assert.ok((await h.prisma.productBatch.count()) >= 1, 'stock goes in for pakka bills');
  const missing = await h.saveBill(USER, { invoiceDate: '19-12-2026', grandTotal: 10, items: [] });
  assert.equal(missing.status, 400, 'invoice number still mandatory for pakka bills');
});

test('Exports: GST summary leaves it out; purchase export has it with GST: Nahi', async () => {
  const { items, gst } = await purchaseWorkbook();
  const kbRow = items.find((x) => x['Invoice No'] === 'KB-001');
  assert.ok(kbRow, 'Bina GST bill in purchase export');
  assert.equal(kbRow.GST, 'Nahi');
  assert.equal(kbRow.Amount, 10000);
  const pakka = items.find((x) => x['Invoice No'] === 'TS1001');
  assert.equal(pakka.GST, 'Haan');
  assert.ok(!gst.some((x) => x['Invoice No'] === 'KB-001'), 'not in GST summary');
  assert.ok(gst.some((x) => x['Invoice No'] === 'TS1001'));

  const preview = await h.api('POST', `/exports/user/${USER}/preview`, { type: 'purchases' });
  assert.equal(preview.body.rowCount, 2);
});

test('Edit with history; amount cut below paid moves the extra to advance', async () => {
  const r = await h.api('PATCH', `/bills/non-gst/${kbId}`, { amount: 8000, note: 'galat amount tha', nonGstReason: 'ESTIMATE' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.released, 2000);
  const l = await ledger();
  assert.equal(l.bills.find((b) => b.id === kbId).status, 'paid');
  assert.equal(l.distributor.onAccountAvailable, 2000);
  assert.equal(l.distributor.outstanding, -2000);

  const hist = await h.prisma.billEditLog.findMany({ where: { billId: kbId } });
  const fields = hist.map((x) => x.field).sort();
  assert.deepEqual(fields, ['amount', 'nonGstReason', 'note']);
  assert.equal(hist.find((x) => x.field === 'amount').oldValue, '10000');

  // Clearing the number keeps the KB number
  const r2 = await h.api('PATCH', `/bills/non-gst/${kbId}`, { invoiceNumber: '' });
  assert.equal(r2.body.bill.invoiceNumber, 'KB-001');
});

test('No delete, only archive; archive moves paid money to advance; restore brings it back', async () => {
  const del = await h.api('DELETE', `/bills/${kbId}`);
  assert.equal(del.status, 409);
  assert.equal(del.body.code, 'ARCHIVE_ONLY');

  const a = await h.api('POST', `/bills/non-gst/${kbId}/archive`, { reason: 'double entry' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.released, 8000);
  let l = await ledger();
  assert.ok(!l.bills.some((b) => b.id === kbId));
  assert.equal(l.distributor.onAccountAvailable, 10000);
  assert.ok(await h.prisma.bill.findUnique({ where: { id: kbId } }), 'row is kept');
  const { items } = await purchaseWorkbook();
  assert.ok(!items.some((x) => x['Invoice No'] === 'KB-001'), 'archived bill not exported');

  const u = await h.api('POST', `/bills/non-gst/${kbId}/unarchive`, {});
  assert.equal(u.status, 200);
  assert.ok(u.body.onAccountPrompt, 'asks before adjusting advance');
  l = await ledger();
  assert.equal(l.bills.find((b) => b.id === kbId).status, 'unpaid');
});

test('Photo can be added later', async () => {
  const { baseUrlOf, tokenOf } = h;
  const fd = new FormData();
  fd.append('photo', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'kb.jpg');
  const res = await fetch(`${baseUrlOf()}/bills/user/${USER}/non-gst/${kbId}/photo`, {
    method: 'POST', body: fd, headers: { Authorization: `Bearer ${tokenOf(USER)}` },
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.match(body.bill.filePath, new RegExp(`^/uploads/bills/\\d+-${USER}-kb\\.jpg$`));
  const log = await h.prisma.billEditLog.findFirst({ where: { billId: kbId, field: 'photo' } });
  assert.ok(log);
  require('fs').rmSync(require('path').join(__dirname, '..', body.bill.filePath), { force: true });
});

test('Next one without a number is KB-002; a typed number is kept', async () => {
  let r = await h.api('POST', `/bills/user/${USER}/non-gst`, { distributorId: bhupinder, amount: 300, invoiceDate: '20-12-2026', nonGstReason: 'GST_FREE_ITEM' });
  assert.equal(r.body.bill.invoiceNumber, 'KB-002');
  r = await h.api('POST', `/bills/user/${USER}/non-gst`, { distributorId: bhupinder, amount: 300, invoiceDate: '20-12-2026', invoiceNumber: 'CM-77', nonGstReason: 'ESTIMATE', note: 'cash memo' });
  assert.equal(r.body.bill.invoiceNumber, 'CM-77');
  assert.equal(r.body.bill.remarks, 'cash memo');
});
