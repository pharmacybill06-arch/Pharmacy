/**
 * Prices read off purchase bills, saved with the result of the math check.
 *
 * MEASURE ONLY. These prices live in BillItemPrice and nowhere else: BillItem.rate/mrp and
 * ProductBatch.mrp/purchaseRate stay as they were, so Quick Sell, profit, stock value,
 * expiry and exports cannot pick them up. Whether to use them is decided from the report.
 */
const prisma = require('../models/prisma');
const clock = require('../utils/clock');
const { IST_OFFSET_MS, istDayKey, istCalendarDate } = require('../utils/istDate');
const { PRICE_FIELDS, toNum, checkLine, withAmountBasis, netRate, mrpWarning, hasAnyPrice } = require('../utils/linePrice');
const { normalizeBatchNumber } = require('./batchService');
const { normalizeProductName } = require('./productService');

const REPORT_DAYS = 14;
const COMPARED_FIELDS = [...PRICE_FIELDS, 'quantity', 'freeQuantity'];

const batchKey = (name, batch) => `${normalizeProductName(name || '')}|${normalizeBatchNumber(batch)}`;

/**
 * MRP of each item's batch on earlier bills (the latest one), in the same order.
 * @returns {Promise<(number|null)[]>}
 */
async function findPreviousMrps(userId, items) {
  const batches = [...new Set(items.map((i) => normalizeBatchNumber(i?.batchNumber)).filter(Boolean))];
  if (!batches.length) return items.map(() => null);

  const earlier = await prisma.billItemPrice.findMany({
    where: {
      userId,
      batchNumberNormalized: { in: batches },
      mrp: { not: null },
      billItem: { bill: { status: { not: 'draft' } } },
    },
    select: {
      mrp: true,
      batchNumberNormalized: true,
      billItem: { select: { name: true, product: { select: { name: true } } } },
    },
    orderBy: { createdAt: 'asc' },
  });
  const known = new Map();
  for (const row of earlier) {
    // Under the name on that bill and under the catalog name (renamed or re-linked items)
    for (const name of [row.billItem.name, row.billItem.product?.name]) {
      if (name) known.set(batchKey(name, row.batchNumberNormalized), row.mrp);
    }
  }
  return items.map((i) => (normalizeBatchNumber(i?.batchNumber) ? known.get(batchKey(i?.name, i?.batchNumber)) ?? null : null));
}

/** Did the user change a number the AI had read? */
function wasCorrected(read, line) {
  return COMPARED_FIELDS.some((f) => {
    // A blank discount, scheme or free qty means 0
    const blank = ['discountPercent', 'schemePercent', 'freeQuantity', 'quantity'].includes(f) ? 0 : null;
    return (toNum(read[f]) ?? blank) !== (toNum(line[f]) ?? blank);
  });
}

function resultOf(line, read) {
  const check = checkLine(line);
  // Every price wiped by hand on a line the AI had read: nothing adds up, so it is a fail.
  const status = check.status === 'pass' ? 'pass' : 'fail';
  const corrected = !!read && wasCorrected(read, line);
  return {
    amountBasis: line.amountBasis || 'final',
    netRate: netRate(line),
    status,
    failReasons: check.reasons.map((r) => r.code),
    result: status === 'pass' && corrected ? 'fixed' : status,
  };
}

const pick = (values, fields) => Object.fromEntries(fields.map((f) => [f, toNum(values?.[f])]));

/** Row to save for one line of the review screen, or null when it carries no price at all. */
function buildLinePrice(userId, item, previousMrp, { amountBasis, readBasis } = {}) {
  const price = item?.linePrice || {};
  const read = item?.linePriceRead && typeof item.linePriceRead === 'object' ? item.linePriceRead : null;
  if (!read && !hasAnyPrice(price)) return null;

  const line = { ...pick(price, PRICE_FIELDS), quantity: item.quantity, freeQuantity: item.freeQuantity, amountBasis };

  const data = {
    userId,
    batchNumberNormalized: normalizeBatchNumber(item.batchNumber) || null,
    ...pick(price, PRICE_FIELDS),
    ...resultOf(line, read),
    previousMrp: mrpWarning(line.mrp, previousMrp) ? previousMrp : null,
  };
  if (read) {
    const readValues = pick(read, COMPARED_FIELDS);
    const readCheck = checkLine({ ...readValues, amountBasis: readBasis });
    data.readValues = readValues;
    data.readStatus = readCheck.status === 'pass' ? 'pass' : 'fail';
    data.readReasons = readCheck.status === 'empty' ? ['NOT_READ'] : readCheck.reasons.map((r) => r.code);
  }
  return data;
}

/**
 * Nested-create data per item: spread into each BillItem create. Never throws, because
 * prices are an extra: a problem here must not stop a bill from being saved.
 */
async function linePriceCreates(userId, items) {
  try {
    const previous = await findPreviousMrps(userId, items);
    // What AMOUNT means on this bill: once from the saved numbers, once from what the AI read
    const now = withAmountBasis(items.map((i) => ({ ...i?.linePrice, quantity: i?.quantity })));
    const asRead = withAmountBasis(items.map((i) => ({ ...i?.linePriceRead })));
    return items.map((item, i) => {
      const data = buildLinePrice(userId, item, previous[i], {
        amountBasis: now[i].amountBasis, readBasis: asRead[i].amountBasis,
      });
      return data ? { linePrice: { create: data } } : {};
    });
  } catch (error) {
    console.error('[LINE PRICE] Prices not saved (non-fatal):', error.message);
    return items.map(() => ({}));
  }
}

/** Qty or free qty of a saved line was corrected: net rate and check follow. */
async function recheckSavedLine(tx, billItem) {
  const row = await tx.billItemPrice.findUnique({ where: { billItemId: billItem.id } });
  if (!row) return;
  const line = { ...row, quantity: billItem.quantity, freeQuantity: billItem.freeQuantity };
  await tx.billItemPrice.update({ where: { id: row.id }, data: resultOf(line, row.readValues) });
}

const percent = (n, total) => (total ? Math.round((n / total) * 100) : 0);

/** "Pichle 14 din: X% lines pass, Y% user ne theek ki." Only lines the AI read count. */
async function getReport(userId) {
  const now = clock.now();
  // Midnight IST, 13 days before today: 14 calendar days including today
  const from = new Date(istCalendarDate(now).getTime() - IST_OFFSET_MS - (REPORT_DAYS - 1) * 24 * 60 * 60 * 1000);
  const rows = await prisma.billItemPrice.findMany({
    where: {
      userId,
      createdAt: { gte: from },
      readStatus: { not: null },
      billItem: { bill: { status: { not: 'draft' } } },
    },
    select: { result: true, readStatus: true, readReasons: true, billItem: { select: { billId: true } } },
  });

  const count = (fn) => rows.filter(fn).length;
  const total = rows.length;
  const pass = count((r) => r.result === 'pass');
  const fixed = count((r) => r.result === 'fixed');
  const fail = count((r) => r.result === 'fail');
  const reasons = {};
  for (const r of rows) for (const code of r.readReasons) reasons[code] = (reasons[code] || 0) + 1;

  return {
    days: REPORT_DAYS,
    from: istDayKey(from),
    to: istDayKey(now),
    bills: new Set(rows.map((r) => r.billItem.billId)).size,
    total,
    pass,
    fixed,
    fail,
    passPercent: percent(pass, total),
    fixedPercent: percent(fixed, total),
    failPercent: percent(fail, total),
    // The check said OK but the user still changed a number: errors the math cannot see
    // (a wrong MRP, for example).
    missedByCheck: count((r) => r.readStatus === 'pass' && r.result === 'fixed'),
    reasons: Object.entries(reasons)
      .map(([code, n]) => ({ code, count: n }))
      .sort((a, b) => b.count - a.count),
    summary: total
      ? `Pichle ${REPORT_DAYS} din: ${percent(pass, total)}% lines pass, ${percent(fixed, total)}% user ne theek ki.`
      : `Pichle ${REPORT_DAYS} din me koi bill scan karke save nahi hua.`,
  };
}

module.exports = { findPreviousMrps, buildLinePrice, linePriceCreates, recheckSavedLine, getReport };
