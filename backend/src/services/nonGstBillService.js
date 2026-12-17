/**
 * "Bina GST ka bill" — a distributor bill without GST.
 *
 * Only an amount, a date, an optional number (auto KB-001, KB-002… per shop), a reason,
 * an optional note and an optional photo. No items are asked and no stock goes in.
 *
 * It is a normal purchase Bill row (billType "purchase", isNonGst true), so the khata,
 * outstanding, FIFO (allocationEngine) and the advance prompt treat it like any bill.
 * It always has a number and a date, so it never shows as "details baaki".
 * Left out of the GST summary; in the purchase export with "GST: Nahi".
 *
 * Archive only, never delete. Every edit/archive/restore/photo goes to BillEditLog.
 * The normal (pakka) bill upload flow does not touch this file.
 */

const prisma = require('../models/prisma');
const { assertInteractiveBill, httpError } = require('./billDetailsService');
const { parseInvoiceDate } = require('../utils/dateUtils');
const { istDayKey } = require('../utils/istDate');
const { round2 } = require('./allocationEngine');

const REASONS = {
  SUPPLIER_UNREGISTERED: 'Supplier GST me registered nahi',
  GST_FREE_ITEM: 'GST-free item',
  ESTIMATE: 'Estimate / cash memo',
};

const NUMBER_PREFIX = 'KB-';

function parseAmount(value) {
  if (value === undefined || value === null || value === '') return null;
  const num = typeof value === 'number' ? value : parseFloat(String(value).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? round2(num) : null;
}

function toDate(value) {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date) return value;
  return parseInvoiceDate(value);
}

function assertAmount(amount) {
  if (!(amount > 0)) throw httpError(400, 'INVALID_AMOUNT', 'Amount zaroori hai (0 se zyada)', { field: 'amount' });
}

function assertReason(reason) {
  if (!REASONS[reason]) {
    throw httpError(400, 'INVALID_REASON', 'Wajah list me se chunein', {
      field: 'nonGstReason',
      allowed: Object.keys(REASONS),
    });
  }
}

/**
 * Same date rules as every other bill (dateRules.validateBillDates): date required,
 * not in the future, > 12 months old needs confirmOldDate. The number is never required
 * here because the app fills KB-xxx itself.
 */
function assertDate(invoiceDate, { confirmOldDate }) {
  assertInteractiveBill(
    { invoiceNumber: 'KB', invoiceDate, items: [] },
    { confirmOldDate, requireDetails: true }
  );
}

/** Next KB-001 style number for this shop. Runs inside the save transaction. */
async function nextNumber(tx, userId) {
  const rows = await tx.bill.findMany({
    where: { userId, isNonGst: true, invoiceNumber: { startsWith: NUMBER_PREFIX } },
    select: { invoiceNumber: true },
  });
  let max = 0;
  for (const r of rows) {
    const m = /^KB-(\d+)$/.exec(r.invoiceNumber || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${NUMBER_PREFIX}${String(max + 1).padStart(3, '0')}`;
}

function cleanText(value) {
  if (value === undefined) return undefined;
  const t = value === null ? '' : String(value).trim();
  return t || null;
}

async function loadOwnBill(userId, billId) {
  const bill = await prisma.bill.findFirst({ where: { id: billId, userId } });
  if (!bill) throw httpError(404, 'NOT_FOUND', 'Bill nahi mila');
  if (!bill.isNonGst) throw httpError(400, 'NOT_NON_GST', 'Ye Bina GST bill nahi hai');
  return bill;
}

function stringify(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return istDayKey(value);
  return String(value);
}

/**
 * Take `amount` off this bill's payment allocations (latest payment first) and put it
 * on account for the same payment. Used when a Bina GST bill is archived or its amount
 * is cut below what is already paid: the money stays with the distributor as advance,
 * and the app can offer it on another bill (advance prompt). Never deletes a payment.
 */
async function releaseAllocations(tx, billId, amount) {
  let left = round2(amount);
  if (left <= 0.005) return 0;
  const rows = await tx.paymentAllocation.findMany({
    where: { billId, allocationType: 'bill', payment: { isArchived: false } },
    include: { payment: { select: { id: true, paymentDate: true, createdAt: true } } },
  });
  rows.sort((a, b) =>
    (new Date(b.payment.paymentDate || b.payment.createdAt) - new Date(a.payment.paymentDate || a.payment.createdAt)) ||
    (new Date(b.createdAt) - new Date(a.createdAt))
  );

  let released = 0;
  for (const row of rows) {
    if (left <= 0.005) break;
    const cut = round2(Math.min(row.allocatedAmount, left));
    const remain = round2(row.allocatedAmount - cut);
    if (remain <= 0.005) await tx.paymentAllocation.delete({ where: { id: row.id } });
    else await tx.paymentAllocation.update({ where: { id: row.id }, data: { allocatedAmount: remain } });

    const onAccount = await tx.paymentAllocation.findFirst({
      where: { paymentId: row.paymentId, allocationType: 'on_account' },
    });
    if (onAccount) {
      await tx.paymentAllocation.update({
        where: { id: onAccount.id },
        data: { allocatedAmount: round2(onAccount.allocatedAmount + cut) },
      });
    } else {
      await tx.paymentAllocation.create({
        data: { paymentId: row.paymentId, billId: null, allocationType: 'on_account', allocatedAmount: cut },
      });
    }
    left = round2(left - cut);
    released = round2(released + cut);
  }
  return released;
}

async function paidOnBill(tx, billId) {
  const agg = await tx.paymentAllocation.aggregate({
    where: { billId, allocationType: 'bill', payment: { isArchived: false } },
    _sum: { allocatedAmount: true },
  });
  return round2(agg._sum.allocatedAmount || 0);
}

/**
 * data: { distributorId, amount, invoiceDate (DD-MM-YYYY|ISO), invoiceNumber?, nonGstReason,
 *         note?, confirmOldDate? }
 */
async function createNonGstBill(userId, data = {}) {
  const amount = parseAmount(data.amount);
  assertAmount(amount);
  assertReason(data.nonGstReason);
  if (!data.distributorId) throw httpError(400, 'MISSING_DISTRIBUTOR', 'Distributor zaroori hai', { field: 'distributorId' });

  const distributor = await prisma.distributor.findFirst({ where: { id: data.distributorId, userId } });
  if (!distributor) throw httpError(404, 'NOT_FOUND', 'Distributor nahi mila');

  assertDate(data.invoiceDate, { confirmOldDate: !!data.confirmOldDate });
  const invoiceDate = toDate(data.invoiceDate);
  const typedNumber = cleanText(data.invoiceNumber);

  return prisma.$transaction(async (tx) => {
    const invoiceNumber = typedNumber || (await nextNumber(tx, userId));
    return tx.bill.create({
      data: {
        userId,
        billType: 'purchase',
        distributorId: distributor.id,
        pharmacyName: distributor.name,
        // No photo yet: it can be added later (POST .../photo)
        fileName: '',
        filePath: '',
        fileSize: 0,
        mimeType: '',
        invoiceNumber,
        invoiceDate,
        grandTotal: amount,
        remarks: cleanText(data.note) || null,
        status: 'completed',
        isNonGst: true,
        nonGstReason: data.nonGstReason,
        processedAt: new Date(),
      },
    });
  });
}

const EDITABLE = ['amount', 'invoiceDate', 'invoiceNumber', 'nonGstReason', 'note'];

/** Edit any of amount / date / number / reason / note. Each changed field is logged. */
async function updateNonGstBill(userId, billId, data = {}) {
  const bill = await loadOwnBill(userId, billId);
  if (bill.isArchived) throw httpError(409, 'ARCHIVED', 'Archived bill edit nahi hota. Pehle wapas laayein.');

  const next = {};
  if (data.amount !== undefined) {
    const amount = parseAmount(data.amount);
    assertAmount(amount);
    next.grandTotal = amount;
  }
  if (data.invoiceDate !== undefined) {
    assertDate(data.invoiceDate, { confirmOldDate: !!data.confirmOldDate });
    next.invoiceDate = toDate(data.invoiceDate);
  }
  if (data.nonGstReason !== undefined) {
    assertReason(data.nonGstReason);
    next.nonGstReason = data.nonGstReason;
  }
  if (data.note !== undefined) next.remarks = cleanText(data.note);

  return prisma.$transaction(async (tx) => {
    if (data.invoiceNumber !== undefined) {
      next.invoiceNumber = cleanText(data.invoiceNumber) || (bill.invoiceNumber?.startsWith(NUMBER_PREFIX)
        ? bill.invoiceNumber
        : await nextNumber(tx, userId));
    }

    const fieldMap = { grandTotal: 'amount', invoiceDate: 'invoiceDate', invoiceNumber: 'invoiceNumber', nonGstReason: 'nonGstReason', remarks: 'note' };
    const changes = [];
    for (const [col, label] of Object.entries(fieldMap)) {
      if (!(col in next)) continue;
      const before = stringify(bill[col]);
      const after = stringify(next[col]);
      if (before !== after) changes.push({ field: label, oldValue: before, newValue: after });
    }
    if (changes.length === 0) return { bill, released: 0, changes: [] };

    let released = 0;
    if ('grandTotal' in next) {
      const paid = await paidOnBill(tx, billId);
      if (paid > next.grandTotal + 0.005) released = await releaseAllocations(tx, billId, round2(paid - next.grandTotal));
    }

    const updated = await tx.bill.update({ where: { id: billId }, data: next });
    await tx.billEditLog.createMany({
      data: changes.map((c) => ({
        billId,
        field: c.field,
        oldValue: c.oldValue,
        newValue: c.newValue,
        note: c.field === 'amount' && released > 0 ? `₹${released} payment advance (on account) me gaya` : null,
      })),
    });
    return { bill: updated, released, changes };
  });
}

/** Archive (never delete). Money already paid on it becomes advance for that distributor. */
async function archiveNonGstBill(userId, billId, { reason } = {}) {
  const bill = await loadOwnBill(userId, billId);
  if (bill.isArchived) return { bill, released: 0 };
  return prisma.$transaction(async (tx) => {
    const paid = await paidOnBill(tx, billId);
    const released = paid > 0.005 ? await releaseAllocations(tx, billId, paid) : 0;
    const updated = await tx.bill.update({ where: { id: billId }, data: { isArchived: true, archivedAt: new Date() } });
    await tx.billEditLog.create({
      data: {
        billId,
        field: 'archived',
        oldValue: 'false',
        newValue: 'true',
        note: [cleanText(reason), released > 0 ? `₹${released} payment advance (on account) me gaya` : null].filter(Boolean).join(' · ') || null,
      },
    });
    return { bill: updated, released };
  });
}

async function unarchiveNonGstBill(userId, billId) {
  const bill = await loadOwnBill(userId, billId);
  if (!bill.isArchived) return { bill };
  return prisma.$transaction(async (tx) => {
    const updated = await tx.bill.update({ where: { id: billId }, data: { isArchived: false, archivedAt: null } });
    await tx.billEditLog.create({ data: { billId, field: 'archived', oldValue: 'true', newValue: 'false' } });
    return { bill: updated };
  });
}

/** Store the photo bytes; returns the '/uploads/bills/<ts>-<userId>-<name>' path. */
async function storePhoto(userId, file) {
  let storage = null;
  try {
    storage = require('./storageService'); // permanent storage (R2/S3) when present
  } catch (e) {
    storage = null;
  }
  if (storage && typeof storage.saveUpload === 'function') return storage.saveUpload('bills', userId, file);

  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '../../uploads/bills');
  fs.mkdirSync(dir, { recursive: true });
  const safe = String(file.originalname || 'photo.jpg').replace(/[^A-Za-z0-9._-]/g, '_');
  const name = `${Date.now()}-${userId}-${safe}`;
  fs.writeFileSync(path.join(dir, name), file.buffer);
  return `/uploads/bills/${name}`;
}

/**
 * Attach/replace the photo (owner-checked by GET /uploads). Items are NOT read from it
 * yet; the old photo path stays in the edit history.
 */
async function saveNonGstPhoto(userId, billId, file) {
  if (!file || !file.buffer) throw httpError(400, 'NO_FILE', 'Photo nahi mili');
  const bill = await loadOwnBill(userId, billId);
  const filePath = await storePhoto(userId, file);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.bill.update({
      where: { id: billId },
      data: { fileName: file.originalname || 'photo', filePath, fileSize: file.size || 0, mimeType: file.mimetype || '' },
    });
    await tx.billEditLog.create({
      data: { billId, field: 'photo', oldValue: bill.filePath || null, newValue: filePath },
    });
    return updated;
  });
}

function reasonLabel(code) {
  return REASONS[code] || null;
}

module.exports = {
  REASONS,
  reasonLabel,
  nextNumber,
  createNonGstBill,
  updateNonGstBill,
  archiveNonGstBill,
  unarchiveNonGstBill,
  saveNonGstPhoto,
  releaseAllocations,
  EDITABLE,
};
