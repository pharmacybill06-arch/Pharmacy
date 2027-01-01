/**
 * Monthly Expiry Report.
 *
 * Generated on the 1st of every month at 08:00 IST for the PREVIOUS calendar month
 * (report on 1 Dec covers November). One MonthlyReport row per user per month; the
 * unique (userId, month) key is the lock, so the cron, the startup missed-report check
 * and a manual /run-due call can all fire without ever making a second report or a
 * second push.
 *
 * No rupee figures anywhere: BillItem.rate / itemTotal are not reliable enough to show
 * an amount. Counts, batches and quantities only.
 *
 * Contents (all dates are IST calendar days):
 *   expiredLastMonth   batches whose expiry date fell in the report month and that were
 *                      still on the shelf (not marked sold / returned / written off)
 *   expiringSoon       still-active batches expiring 0-30, 31-60, 61-90 days after the
 *                      generation day (disjoint buckets, each with count + list)
 *   actionsLastMonth   what the shop did in the report month: sold (expiry panel),
 *                      returned (Purchase Return, not deleted), written off
 *   qtyMissing         batches in the 90-day window whose remaining qty was never entered
 */

const prisma = require('../models/prisma');
const clock = require('../utils/clock');
const { IST_OFFSET_MS, istDayKey } = require('../utils/istDate');
const { parseExpiryToUtcDate } = require('../utils/dateUtils');

const REPORT_TYPE = 'expiry';
const SEND_HOUR_IST = 8;
// A report found missing more than this many days after the 1st is still generated,
// but no push goes out: a "your November report" ping on the 20th is noise.
const LATE_PUSH_CUTOFF_DAYS = parseInt(process.env.MONTHLY_REPORT_LATE_PUSH_DAYS || '7', 10);

const DAY_MS = 86_400_000;

// ─── date helpers (IST day keys 'YYYY-MM-DD', month keys 'YYYY-MM') ──────────

function dayKeyToUtc(key) {
  return new Date(`${key}T00:00:00.000Z`);
}

function addDaysToKey(key, days) {
  return new Date(dayKeyToUtc(key).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetweenKeys(from, to) {
  return Math.round((dayKeyToUtc(to) - dayKeyToUtc(from)) / DAY_MS);
}

function previousMonthKey(dayKey) {
  const [y, m] = dayKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return d.toISOString().slice(0, 7);
}

function monthRange(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const start = `${monthKey}-01`;
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  // Real-instant bounds for timestamp columns (archivedAt): IST midnight to IST midnight
  const startInstant = new Date(dayKeyToUtc(start).getTime() - IST_OFFSET_MS);
  const endInstant = new Date(dayKeyToUtc(addDaysToKey(end, 1)).getTime() - IST_OFFSET_MS);
  return { start, end, startInstant, endInstant };
}

/** The instant a month's report is due: the 1st of the NEXT month, 08:00 IST. */
function dueInstantFor(monthKey) {
  const { end } = monthRange(monthKey);
  const firstOfNext = addDaysToKey(end, 1);
  return new Date(dayKeyToUtc(firstOfNext).getTime() + SEND_HOUR_IST * 3600_000 - IST_OFFSET_MS);
}

/** Which month's report should exist by `now`. Before 08:00 IST on the 1st it is the month before. */
function dueMonthKey(now = clock.now()) {
  const today = istDayKey(now);
  let month = previousMonthKey(today);
  if (now < dueInstantFor(month)) month = previousMonthKey(`${month}-01`);
  return month;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function monthLabel(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

const num = (v) => (v == null ? null : Number(v));

// ─── build ───────────────────────────────────────────────────────────────────

/**
 * Build the report data for one user. Pure read; writes nothing.
 * @param {string} userId
 * @param {string} monthKey  'YYYY-MM' the report covers
 * @param {string} asOfKey   IST day the forward-looking buckets count from (generation day)
 */
async function buildExpiryReport(userId, monthKey, asOfKey) {
  const { start, end, startInstant, endInstant } = monthRange(monthKey);

  const billItems = await prisma.billItem.findMany({
    where: { bill: { userId }, expiryDate: { not: null } },
    select: {
      id: true,
      name: true,
      batchNumber: true,
      expiryDate: true,
      quantity: true,
      remainingQty: true,
      unit: true,
      packLabel: true,
      expiryStatus: true,
      archiveReason: true,
      archivedAt: true,
      bill: { select: { pharmacyName: true, distributor: { select: { name: true } } } },
    },
  });

  const row = (bi, expiryKey) => ({
    billItemId: bi.id,
    product: bi.name,
    batch: bi.batchNumber || null,
    expiry: expiryKey,
    expiryRaw: bi.expiryDate,
    // Remaining qty the pharmacist entered; null = never entered (billQty is what was bought)
    qty: num(bi.remainingQty),
    billQty: num(bi.quantity),
    unit: bi.packLabel || bi.unit || null,
    distributor: bi.bill?.distributor?.name || bi.bill?.pharmacyName || null,
  });

  const expiredLastMonth = [];
  const buckets = { d0_30: [], d31_60: [], d61_90: [] };
  const sold = [];
  const writtenOff = [];

  for (const bi of billItems) {
    const exp = parseExpiryToUtcDate(bi.expiryDate);
    const expiryKey = exp ? exp.toISOString().slice(0, 10) : null;
    const isActive = !bi.expiryStatus || bi.expiryStatus === 'active';
    const actioned = bi.expiryStatus === 'archived' && ['sold', 'returned', 'writeoff'].includes(bi.archiveReason);

    // Expired in the report month and still on the shelf. Auto-archived ('expired') rows count:
    // the expiry screen archives them when it loads, without anyone acting on them.
    if (expiryKey && expiryKey >= start && expiryKey <= end && !actioned) {
      expiredLastMonth.push(row(bi, expiryKey));
    }

    if (isActive && expiryKey && expiryKey >= asOfKey) {
      const days = daysBetweenKeys(asOfKey, expiryKey);
      const r = { ...row(bi, expiryKey), daysLeft: days };
      if (days <= 30) buckets.d0_30.push(r);
      else if (days <= 60) buckets.d31_60.push(r);
      else if (days <= 90) buckets.d61_90.push(r);
    }

    const at = bi.archivedAt;
    if (bi.expiryStatus === 'archived' && at && at >= startInstant && at < endInstant) {
      const r = { ...row(bi, expiryKey), actionDate: istDayKey(at) };
      if (bi.archiveReason === 'sold') sold.push(r);
      else if (bi.archiveReason === 'writeoff') writtenOff.push(r);
      // 'returned' comes from Purchase Return below (the real record, with qty)
    }
  }

  // Returns: Purchase Return is the source of truth (stock + ledger). returnDate is a
  // calendar date stored at UTC midnight, so compare against the day keys.
  const returnItems = await prisma.purchaseReturnItem.findMany({
    where: {
      purchaseReturn: {
        userId,
        isDeleted: false,
        returnDate: { gte: dayKeyToUtc(start), lt: dayKeyToUtc(addDaysToKey(end, 1)) },
      },
    },
    select: {
      qtyBase: true,
      batch: { select: { batchNumber: true, expiryDate: true } },
      product: { select: { name: true, packSize: true, packLabel: true, baseUnit: true } },
      purchaseReturn: {
        select: { returnNumber: true, returnDate: true, reason: true, status: true, distributor: { select: { name: true } } },
      },
    },
  });
  const returned = returnItems.map((it) => {
    const packSize = it.product?.packSize > 0 ? it.product.packSize : 1;
    const packs = Math.round((it.qtyBase / packSize) * 100) / 100;
    return {
      product: it.product?.name || null,
      batch: it.batch?.batchNumber || null,
      expiry: it.batch?.expiryDate ? it.batch.expiryDate.toISOString().slice(0, 10) : null,
      qty: packSize > 1 ? packs : it.qtyBase,
      unit: packSize > 1 ? it.product?.packLabel || 'pack' : it.product?.baseUnit || null,
      qtyBase: it.qtyBase,
      distributor: it.purchaseReturn?.distributor?.name || null,
      returnNumber: it.purchaseReturn?.returnNumber,
      reason: it.purchaseReturn?.reason,
      status: it.purchaseReturn?.status,
      actionDate: istDayKey(it.purchaseReturn?.returnDate),
    };
  });

  const byExpiry = (a, b) => String(a.expiry || '').localeCompare(String(b.expiry || ''));
  const byName = (a, b) => String(a.product || '').localeCompare(String(b.product || ''));
  expiredLastMonth.sort(byExpiry);
  Object.values(buckets).forEach((l) => l.sort(byExpiry));
  [sold, writtenOff, returned].forEach((l) => l.sort((a, b) => String(a.actionDate).localeCompare(String(b.actionDate)) || byName(a, b)));

  const window = [...buckets.d0_30, ...buckets.d31_60, ...buckets.d61_90];
  const qtyMissing = window.filter((r) => r.qty == null);

  return {
    version: 1,
    type: REPORT_TYPE,
    month: monthKey,
    monthLabel: monthLabel(monthKey),
    period: { start, end },
    asOf: asOfKey,
    summary: {
      expiredCount: expiredLastMonth.length,
      expiredQtyUnknown: expiredLastMonth.filter((r) => r.qty == null).length,
      expiringIn30: buckets.d0_30.length,
      expiringIn31to60: buckets.d31_60.length,
      expiringIn61to90: buckets.d61_90.length,
      expiringIn90Total: window.length,
      soldCount: sold.length,
      returnedCount: returned.length,
      writtenOffCount: writtenOff.length,
      qtyMissingCount: qtyMissing.length,
    },
    expiredLastMonth,
    expiringSoon: buckets,
    actionsLastMonth: { sold, returned, writtenOff },
    qtyMissing,
  };
}

// ─── generate + push ─────────────────────────────────────────────────────────

function pushText(data) {
  const s = data.summary;
  return {
    title: `${data.monthLabel} expiry report`,
    body: `${s.expiredCount} batch expire hue · ${s.expiringIn30} agle 30 din mein expire honge`,
  };
}

/**
 * Generate (if missing) one user's report for `monthKey` and send its push.
 * Returns { status: 'created' | 'exists', report }.
 */
async function generateForUser(userId, monthKey, { now = clock.now(), sendPush = true } = {}) {
  const existing = await prisma.monthlyReport.findUnique({ where: { userId_month: { userId, month: monthKey } } });
  if (existing) return { status: 'exists', report: existing };

  const data = await buildExpiryReport(userId, monthKey, istDayKey(now));

  let report;
  try {
    report = await prisma.monthlyReport.create({
      data: {
        userId,
        month: monthKey,
        type: REPORT_TYPE,
        data,
        expiredCount: data.summary.expiredCount,
        expiringIn30Count: data.summary.expiringIn30,
        generatedAt: now,
      },
    });
  } catch (err) {
    // Someone else (cron vs startup check, or a second instance) won the race. Their push stands.
    if (err.code === 'P2002') {
      return { status: 'exists', report: await prisma.monthlyReport.findUnique({ where: { userId_month: { userId, month: monthKey } } }) };
    }
    throw err;
  }

  if (sendPush) {
    report = await sendReportPush(report, now);
  }
  return { status: 'created', report };
}

async function sendReportPush(report, now = clock.now()) {
  const lateDays = Math.floor((now - dueInstantFor(report.month)) / DAY_MS);
  let pushStatus;
  let pushError = null;

  if (lateDays > LATE_PUSH_CUTOFF_DAYS) {
    pushStatus = 'skipped_late';
  } else {
    const user = await prisma.user.findUnique({ where: { id: report.userId }, select: { expoPushToken: true } });
    if (!user?.expoPushToken) {
      pushStatus = 'no_token';
    } else {
      try {
        const { sendPushNotification } = require('../utils/pushService');
        await sendPushNotification(user.expoPushToken, {
          ...pushText(report.data),
          data: { type: 'monthly_expiry_report', month: report.month },
        });
        pushStatus = 'sent';
      } catch (err) {
        pushStatus = 'failed';
        pushError = String(err.message || err).slice(0, 500);
      }
    }
  }

  return prisma.monthlyReport.update({ where: { id: report.id }, data: { pushStatus, pushError } });
}

/**
 * Make sure every user has the report that should exist by now. Used by the cron
 * (on the 1st, 08:00 IST), on server start (missed-report check), and by /run-due.
 * Users who signed up after the report was due are skipped; their first report is next month.
 */
async function runDueReports({ now = clock.now(), source = 'cron' } = {}) {
  const month = dueMonthKey(now);
  const dueAt = dueInstantFor(month);

  const users = await prisma.user.findMany({
    where: { createdAt: { lt: dueAt }, isArchived: false, monthlyReports: { none: { month } } },
    select: { id: true },
  });

  const results = { month, source, checked: users.length, created: 0, pushed: 0, failed: 0 };
  for (const u of users) {
    try {
      const r = await generateForUser(u.id, month, { now });
      if (r.status === 'created') {
        results.created += 1;
        if (r.report.pushStatus === 'sent') results.pushed += 1;
      }
    } catch (err) {
      results.failed += 1;
      console.error(`[MonthlyReport] ${u.id} ${month} failed:`, err.message);
    }
  }
  console.log(`[MonthlyReport] ${source}: month ${month}, ${results.created} created, ${results.pushed} pushed, ${results.failed} failed`);
  return results;
}

// ─── Excel (optional download) ───────────────────────────────────────────────

async function buildExcel(report, branding) {
  const { brandingLines, addPoweredBy } = require('./workbookBuilder');
  const ExcelJS = require('exceljs');
  const data = report.data;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Setu';

  const s = data.summary;
  const summary = wb.addWorksheet('Summary');
  summary.columns = [{ width: 42 }, { width: 14 }];
  const top = branding ? [...brandingLines(branding).map((l) => [l]), []] : [];
  summary.addRows([
    ...top,
    [`${data.monthLabel} expiry report`],
    [`Period ${data.period.start} to ${data.period.end} · generated ${data.asOf}`],
    [],
    ['Expired last month (batches)', s.expiredCount],
    ['Expiring in 0-30 days', s.expiringIn30],
    ['Expiring in 31-60 days', s.expiringIn31to60],
    ['Expiring in 61-90 days', s.expiringIn61to90],
    ['Sold last month (batches)', s.soldCount],
    ['Returned last month (lines)', s.returnedCount],
    ['Written off last month (batches)', s.writtenOffCount],
    ['Qty not entered (90-day window)', s.qtyMissingCount],
  ]);
  summary.getRow(1).font = { bold: true, size: 14 };
  summary.getRow(top.length + 1).font = { bold: true, size: 14 };
  if (branding) addPoweredBy(summary);

  const qtyCell = (r) => (r.qty == null ? `not entered (bill ${r.billQty ?? '-'})` : r.qty);
  const sheet = (name, headers, rows) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(headers).font = { bold: true };
    rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c) => { c.width = 18; });
    ws.getColumn(1).width = 34;
  };

  sheet('Expired last month', ['Product', 'Batch', 'Expiry', 'Qty', 'Unit', 'Distributor'],
    data.expiredLastMonth.map((r) => [r.product, r.batch, r.expiry, qtyCell(r), r.unit, r.distributor]));
  const soon = [
    ...data.expiringSoon.d0_30.map((r) => ['0-30', r]),
    ...data.expiringSoon.d31_60.map((r) => ['31-60', r]),
    ...data.expiringSoon.d61_90.map((r) => ['61-90', r]),
  ];
  sheet('Expiring 90 days', ['Product', 'Batch', 'Expiry', 'Days left', 'Bucket', 'Qty', 'Unit', 'Distributor'],
    soon.map(([b, r]) => [r.product, r.batch, r.expiry, r.daysLeft, b, qtyCell(r), r.unit, r.distributor]));
  const acts = [
    ...data.actionsLastMonth.sold.map((r) => ['Sold', r]),
    ...data.actionsLastMonth.returned.map((r) => ['Returned', r]),
    ...data.actionsLastMonth.writtenOff.map((r) => ['Written off', r]),
  ];
  sheet('Actions last month', ['Product', 'Action', 'Date', 'Batch', 'Qty', 'Unit', 'Distributor', 'Return no.'],
    acts.map(([a, r]) => [r.product, a, r.actionDate, r.batch, r.qty ?? '', r.unit, r.distributor, r.returnNumber || '']));
  sheet('Qty not entered', ['Product', 'Batch', 'Expiry', 'Days left', 'Bill qty', 'Distributor'],
    data.qtyMissing.map((r) => [r.product, r.batch, r.expiry, r.daysLeft, r.billQty, r.distributor]));

  return wb.xlsx.writeBuffer();
}

module.exports = {
  REPORT_TYPE,
  buildExpiryReport,
  generateForUser,
  runDueReports,
  buildExcel,
  dueMonthKey,
  dueInstantFor,
  previousMonthKey,
  monthRange,
};
