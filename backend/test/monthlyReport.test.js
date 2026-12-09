/**
 * Monthly expiry report: right items in each section (IST month bounds), one report per
 * user per month however many times the cron / startup check runs, push carries the two
 * numbers, late catch-up reports don't push, Excel is optional.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const pushService = require('../src/utils/pushService');
const svc = require('../src/services/monthlyReportService');

const USER = 'user_report';
const LATE_USER = 'user_report_late';
const NEW_USER = 'user_report_new';
const pushes = [];
const realPush = pushService.sendPushNotification;

const CRON_TIME = h.istInstant('2026-12-01T08:00:00');

async function setItem(name, data) {
  const bi = await h.prisma.billItem.findFirst({ where: { name, bill: { userId: USER } } });
  return h.prisma.billItem.update({ where: { id: bi.id }, data });
}

test.before(async () => {
  pushService.sendPushNotification = async (token, msg) => {
    pushes.push({ token, ...msg });
    return { status: 'ok' };
  };
  await h.startServer();
  await h.resetDb();
  await h.createUser(USER);
  await h.prisma.user.update({
    where: { id: USER },
    data: { createdAt: new Date('2026-01-01T00:00:00Z'), expoPushToken: 'ExponentPushToken[test]' },
  });
  h.clock.setNow(h.istInstant('2026-11-30T10:00:00'));

  const r = await h.saveBill(USER, {
    distributor: 'Expiry Pharma',
    invoiceNumber: 'EX-1',
    invoiceDate: '01-10-2026',
    grandTotal: 1000,
    items: [
      { name: 'Expired Nov', batchNumber: 'A1', expiryDate: '15-11-2026', quantity: 5, humanVerified: true },
      { name: 'Expired Nov Sold', batchNumber: 'B1', expiryDate: '11/26', quantity: 4, humanVerified: true },
      { name: 'Soon 24d', batchNumber: 'C1', expiryDate: '25-12-2026', quantity: 6, humanVerified: true },
      { name: 'Soon 45d', batchNumber: 'D1', expiryDate: '15-01-2027', quantity: 7, humanVerified: true },
      { name: 'Soon 81d', batchNumber: 'E1', expiryDate: '20-02-2027', quantity: 8, humanVerified: true },
      { name: 'Far', batchNumber: 'F1', expiryDate: '12/27', quantity: 9, humanVerified: true },
      { name: 'Writeoff Nov 1st', batchNumber: 'G1', expiryDate: '12/27', quantity: 2, humanVerified: true },
      { name: 'Writeoff Dec 1st', batchNumber: 'H1', expiryDate: '12/27', quantity: 2, humanVerified: true },
    ],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));

  await setItem('Expired Nov Sold', { expiryStatus: 'archived', archiveReason: 'sold', archivedAt: h.istInstant('2026-11-20T12:00:00'), remainingQty: 0 });
  await setItem('Soon 24d', { remainingQty: 3 });
  await setItem('Soon 81d', { remainingQty: 8 });
  // 00:30 IST on 1 Nov is November even though it is still 31 Oct in UTC
  await setItem('Writeoff Nov 1st', { expiryStatus: 'archived', archiveReason: 'writeoff', archivedAt: h.istInstant('2026-11-01T00:30:00') });
  // 00:30 IST on 1 Dec is December even though it is still 30 Nov in UTC
  await setItem('Writeoff Dec 1st', { expiryStatus: 'archived', archiveReason: 'writeoff', archivedAt: h.istInstant('2026-12-01T00:30:00') });

  // Purchase Returns: one in November (counted), one on 1 Dec (not)
  const distributorId = (await h.prisma.distributor.findFirst({ where: { userId: USER } })).id;
  const product = await h.prisma.product.create({
    data: { userId: USER, name: 'Dolo 650', nameNormalized: 'dolo650', packSize: 10, packLabel: 'strip', baseUnit: 'tablet' },
  });
  const batch = await h.prisma.productBatch.create({
    data: { productId: product.id, batchNumber: 'DL1', batchNumberNormalized: 'dl1', quantityBase: 100, expiryDate: new Date('2027-01-31T00:00:00Z') },
  });
  let pr = await h.api('POST', `/purchase-returns/user/${USER}`, {
    distributorId, reason: 'NEAR_EXPIRY', returnDate: '2026-11-10', items: [{ batchId: batch.id, qtyBase: 20 }],
  });
  assert.equal(pr.status, 201, JSON.stringify(pr.body));
  h.clock.setNow(h.istInstant('2026-12-01T09:00:00'));
  pr = await h.api('POST', `/purchase-returns/user/${USER}`, {
    distributorId, reason: 'NEAR_EXPIRY', returnDate: '2026-12-01', items: [{ batchId: batch.id, qtyBase: 10 }],
  });
  assert.equal(pr.status, 201, JSON.stringify(pr.body));
});

test.after(async () => {
  pushService.sendPushNotification = realPush;
  await h.stopServer();
});

test('due month: before 08:00 IST on the 1st it is still the older month', () => {
  assert.equal(svc.dueMonthKey(h.istInstant('2026-12-01T07:59:00')), '2026-10');
  assert.equal(svc.dueMonthKey(CRON_TIME), '2026-11');
  assert.equal(svc.dueMonthKey(h.istInstant('2026-12-31T23:59:00')), '2026-11');
  assert.equal(svc.dueMonthKey(h.istInstant('2027-01-01T08:00:00')), '2026-12');
});

test('cron run builds the November report with the right sections, and pushes 2 numbers', async () => {
  const result = await svc.runDueReports({ now: CRON_TIME, source: 'cron' });
  assert.equal(result.month, '2026-11');
  assert.equal(result.created, 1);
  assert.equal(result.pushed, 1);

  const row = await h.prisma.monthlyReport.findUnique({ where: { userId_month: { userId: USER, month: '2026-11' } } });
  const d = row.data;
  assert.equal(row.pushStatus, 'sent');

  assert.deepEqual(d.expiredLastMonth.map((r) => r.product), ['Expired Nov']);
  assert.equal(d.expiredLastMonth[0].qty, null, 'qty never entered');
  assert.equal(d.expiredLastMonth[0].billQty, 5);
  assert.equal(d.expiredLastMonth[0].batch, 'A1');

  assert.deepEqual(d.expiringSoon.d0_30.map((r) => [r.product, r.daysLeft]), [['Soon 24d', 24]]);
  assert.deepEqual(d.expiringSoon.d31_60.map((r) => [r.product, r.daysLeft]), [['Soon 45d', 45]]);
  assert.deepEqual(d.expiringSoon.d61_90.map((r) => [r.product, r.daysLeft]), [['Soon 81d', 81]]);

  assert.deepEqual(d.actionsLastMonth.sold.map((r) => r.product), ['Expired Nov Sold']);
  assert.deepEqual(d.actionsLastMonth.writtenOff.map((r) => r.product), ['Writeoff Nov 1st']);
  assert.equal(d.actionsLastMonth.returned.length, 1);
  assert.equal(d.actionsLastMonth.returned[0].qty, 2, '20 tablets = 2 strips');
  assert.equal(d.actionsLastMonth.returned[0].unit, 'strip');

  assert.deepEqual(d.qtyMissing.map((r) => r.product), ['Soon 45d']);

  assert.equal(row.expiredCount, 1);
  assert.equal(row.expiringIn30Count, 1);
  assert.equal(pushes.length, 1);
  assert.match(pushes[0].body, /^1 batch expire hue · 1 agle 30 din mein/);
  assert.equal(pushes[0].data.type, 'monthly_expiry_report');
  assert.equal(pushes[0].data.month, '2026-11');

  // No rupee figure anywhere in the stored report
  assert.doesNotMatch(JSON.stringify(d), /valueAtRisk|returnValue|unitCost|rate|₹/i);
});

test('cron + startup + second instance never make a second report or a second push', async () => {
  const again = await Promise.all([
    svc.runDueReports({ now: CRON_TIME, source: 'cron' }),
    svc.runDueReports({ now: h.istInstant('2026-12-03T10:00:00'), source: 'startup' }),
    svc.generateForUser(USER, '2026-11', { now: CRON_TIME }),
  ]);
  assert.equal(again[0].created + again[1].created, 0);
  assert.equal(again[2].status, 'exists');
  assert.equal(await h.prisma.monthlyReport.count({ where: { userId: USER } }), 1);
  assert.equal(pushes.length, 1);
});

test('startup catch-up long after the 1st still builds the report but does not push; new users wait', async () => {
  await h.createUser(LATE_USER);
  await h.prisma.user.update({ where: { id: LATE_USER }, data: { createdAt: new Date('2026-06-01T00:00:00Z'), expoPushToken: 'ExponentPushToken[late]' } });
  await h.createUser(NEW_USER);
  await h.prisma.user.update({ where: { id: NEW_USER }, data: { createdAt: h.istInstant('2026-12-05T10:00:00') } });

  const r = await svc.runDueReports({ now: h.istInstant('2026-12-20T10:00:00'), source: 'startup' });
  assert.equal(r.created, 1);
  const late = await h.prisma.monthlyReport.findUnique({ where: { userId_month: { userId: LATE_USER, month: '2026-11' } } });
  assert.equal(late.pushStatus, 'skipped_late');
  assert.equal(await h.prisma.monthlyReport.count({ where: { userId: NEW_USER } }), 0, 'signed up after it was due');
  assert.equal(pushes.length, 1);
});

test('API: list, get, Excel, bad month, missing month, other user', async () => {
  let r = await h.api('GET', `/reports/user/${USER}/monthly`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.reports.map((x) => [x.month, x.expiredCount, x.expiringIn30Count]), [['2026-11', 1, 1]]);

  r = await h.api('GET', `/reports/user/${USER}/monthly/2026-11`);
  assert.equal(r.status, 200);
  assert.equal(r.body.report.monthLabel, 'November 2026');
  assert.equal(r.body.report.summary.expiringIn90Total, 3);

  r = await h.api('GET', `/reports/user/${USER}/monthly/2026-13`);
  assert.equal(r.status, 400);
  r = await h.api('GET', `/reports/user/${USER}/monthly/2026-10`);
  assert.equal(r.status, 404);
  r = await h.api('GET', `/reports/user/${NEW_USER}/monthly/2026-11`);
  assert.equal(r.status, 404);
});

test('API: Excel download is a real xlsx', async () => {
  const ExcelJS = require('exceljs');
  const r = await h.apiRaw('GET', `/reports/user/${USER}/monthly/2026-11/excel`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-export-file-name'), 'Setu_Expiry_Report_2026-11.xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await r.arrayBuffer()));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Summary', 'Expired last month', 'Expiring 90 days', 'Actions last month', 'Qty not entered']);
  assert.equal(wb.getWorksheet('Expired last month').getRow(2).getCell(1).value, 'Expired Nov');
});

test('run-due needs CRON_SECRET', async () => {
  delete process.env.CRON_SECRET;
  let r = await h.api('POST', '/reports/run-due');
  assert.equal(r.status, 503);
  process.env.CRON_SECRET = 's3cret';
  r = await h.api('POST', '/reports/run-due');
  assert.equal(r.status, 401);
  r = await h.apiRaw('POST', '/reports/run-due', { 'x-cron-secret': 's3cret' });
  assert.equal(r.status, 200);
  delete process.env.CRON_SECRET;
});
