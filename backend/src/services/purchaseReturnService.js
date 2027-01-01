const prisma = require('../models/prisma');
const clock = require('../utils/clock');
const { isFutureIst, formatIstDDMMYYYY } = require('../utils/istDate');
const { round3, syncProductStock, compareFefo, formatQuantity } = require('./batchService');
const { planFifo } = require('./allocationEngine');
const ledgerService = require('./ledgerService');
const brandingService = require('./brandingService');
const pdfService = require('./pdfService');

/**
 * Purchase Return — goods sent back to a distributor.
 *
 * Rules:
 *   - Every read and write is scoped by userId (distributor, product, batch, bill item,
 *     credit note).
 *   - A return carries NO amount: distributor, items/batches, qty, reason. Status PENDING.
 *   - Saving a return takes the qty out of ProductBatch stock in the SAME transaction.
 *     Partial qty is fine; more than the batch holds is refused.
 *   - Any batch can be returned, at any time. No expiry-window condition.
 *   - Money arrives on a CreditNote ("Mark as Credited"): the user types the amount
 *     (required) and the credit note no. (optional). One credit note can cover several
 *     PENDING returns of one distributor with one total. Its Payment row (credit_note,
 *     creditNoteId) is the ledger credit line, allocated by planFifo like any payment.
 *   - Soft delete only.
 */

const REASONS = ['NEAR_EXPIRY', 'EXPIRED', 'NON_MOVING', 'DAMAGED', 'WRONG_ITEM', 'EXCESS', 'RATE_DIFF', 'RECALL', 'OTHER'];
const STATUSES = ['PENDING', 'CREDITED', 'REJECTED'];

const MESSAGES = {
  FUTURE_DATE: 'Return ki date future me nahi ho sakti',
  FUTURE_CREDIT_DATE: 'Credit ki date future me nahi ho sakti',
  AMOUNT_REQUIRED: 'Credited amount daalein (0 se zyada). Credit nahi mila to Reject karein.',
  INSUFFICIENT_STOCK: (name, batch, available) =>
    `${name} (batch ${batch}) me sirf ${available} bacha hai. Isse zyada return nahi ho sakta.`,
};

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function fail(status, code, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function parseDate(value, field) {
  if (value === undefined || value === null || value === '') return clock.now();
  const d = new Date(value);
  if (isNaN(d.getTime())) throw fail(400, 'INVALID_DATE', `Invalid ${field}`, { field });
  return d;
}

async function assertDistributor(db, userId, distributorId) {
  if (!distributorId) throw fail(400, 'DISTRIBUTOR_REQUIRED', 'Distributor chuniye');
  const distributor = await db.distributor.findFirst({ where: { id: distributorId, userId } });
  if (!distributor) throw fail(404, 'NOT_FOUND', 'Distributor not found');
  return distributor;
}

async function findOwnedReturn(db, userId, returnId, { includeDeleted = false } = {}) {
  const ret = await db.purchaseReturn.findFirst({
    where: { id: returnId, userId, ...(includeDeleted ? {} : { isDeleted: false }) },
    include: returnInclude(),
  });
  if (!ret) throw fail(404, 'NOT_FOUND', 'Purchase return not found');
  return ret;
}

function returnInclude() {
  return {
    distributor: { select: { id: true, name: true, phone: true } },
    items: {
      include: {
        product: { select: { id: true, name: true, packSize: true, packLabel: true, baseUnit: true } },
        batch: { select: { id: true, batchNumber: true, expiryDate: true, quantityBase: true } },
      },
      orderBy: { createdAt: 'asc' },
    },
    creditNote: { include: creditNoteInclude() },
  };
}

function creditNoteInclude() {
  return {
    returns: { where: { isDeleted: false }, select: { id: true, returnNumber: true } },
    payment: {
      select: {
        id: true, amount: true, paymentDate: true, isArchived: true,
        allocations: { select: { allocationType: true, billId: true, allocatedAmount: true, bill: { select: { invoiceNumber: true } } } },
      },
    },
  };
}

function decorate(ret) {
  if (!ret) return ret;
  const note = ret.creditNote && !ret.creditNote.isDeleted ? ret.creditNote : null;
  return {
    ...ret,
    creditNote: note,
    // The credit note's total. When one note covers several returns this is the shared
    // total, not a per-return split (creditNote.returns lists the others).
    creditedAmount: note ? note.creditedAmount : null,
    creditedAt: note ? note.creditDate : null,
    items: ret.items.map((it) => ({
      ...it,
      qtyLabel: formatQuantity(it.qtyBase, it.product || {}),
    })),
  };
}

function returnNumberOf(n) {
  return `PR-${String(n).padStart(4, '0')}`;
}

async function nextReturnNumber(tx, userId) {
  const count = await tx.purchaseReturn.count({ where: { userId } });
  return returnNumberOf(count + 1);
}

/**
 * Create a return and take its qty out of stock, atomically.
 * data: { distributorId, returnDate?, reason, note?,
 *         items: [{ batchId, qtyBase, sourceBillItemId? }] }
 * No amount here — money is entered only on Mark as Credited.
 */
async function createReturn(userId, data = {}) {
  const { distributorId, reason, note } = data;
  if (!REASONS.includes(reason)) {
    throw fail(400, 'INVALID_REASON', `Reason must be one of: ${REASONS.join(', ')}`, { field: 'reason' });
  }
  const returnDate = parseDate(data.returnDate, 'returnDate');
  if (isFutureIst(returnDate)) throw fail(400, 'FUTURE_RETURN_DATE', MESSAGES.FUTURE_DATE, { field: 'returnDate' });

  const rawItems = Array.isArray(data.items) ? data.items : [];
  if (rawItems.length === 0) throw fail(400, 'ITEMS_REQUIRED', 'Kam se kam ek item chahiye', { field: 'items' });

  // Same batch twice in one return -> one line with the summed qty.
  const byBatch = new Map();
  for (const raw of rawItems) {
    const qty = round3(parseFloat(raw.qtyBase));
    if (!raw.batchId) throw fail(400, 'BATCH_REQUIRED', 'Har item ka batch chahiye', { field: 'items' });
    if (!(qty > 0)) throw fail(400, 'INVALID_QTY', 'Qty 0 se zyada honi chahiye', { field: 'items' });
    const prev = byBatch.get(raw.batchId);
    if (prev) {
      prev.qtyBase = round3(prev.qtyBase + qty);
    } else {
      byBatch.set(raw.batchId, { batchId: raw.batchId, qtyBase: qty, sourceBillItemId: raw.sourceBillItemId || null });
    }
  }

  const attempt = () =>
    prisma.$transaction(async (tx) => {
      await assertDistributor(tx, userId, distributorId);

      const lines = [];
      for (const line of byBatch.values()) {
        const batch = await tx.productBatch.findFirst({
          where: { id: line.batchId, product: { userId } },
          include: { product: { select: { id: true, name: true, packSize: true } } },
        });
        if (!batch) throw fail(404, 'NOT_FOUND', 'Batch not found');

        // Conditional decrement: only succeeds if the batch still holds enough. This is
        // the guard against "return more than stock", race-safe against a sale landing
        // at the same moment.
        const dec = await tx.productBatch.updateMany({
          where: { id: batch.id, quantityBase: { gte: line.qtyBase - 0.0005 } },
          data: { quantityBase: { decrement: line.qtyBase } },
        });
        if (dec.count !== 1) {
          const available = round3(Math.max(0, batch.quantityBase));
          throw fail(409, 'INSUFFICIENT_STOCK', MESSAGES.INSUFFICIENT_STOCK(batch.product.name, batch.batchNumber, available), {
            batchId: batch.id,
            available,
          });
        }

        const packSize = batch.product.packSize || 1;

        // Started from the expiry panel: that bill line's remaining qty drops too, and it
        // leaves the panel once nothing is left.
        let sourceBillItemId = null;
        if (line.sourceBillItemId) {
          const billItem = await tx.billItem.findFirst({
            where: { id: line.sourceBillItemId, bill: { userId } },
            select: { id: true, quantity: true, remainingQty: true },
          });
          if (billItem) {
            sourceBillItemId = billItem.id;
            const before = billItem.remainingQty != null ? billItem.remainingQty : billItem.quantity;
            const after = round3(Math.max(0, before - line.qtyBase / packSize));
            await tx.billItem.update({
              where: { id: billItem.id },
              data:
                after <= 0.0005
                  ? { remainingQty: 0, expiryStatus: 'archived', archiveReason: 'returned', archivedAt: clock.now() }
                  : { remainingQty: after },
            });
          }
        }

        lines.push({
          productId: batch.product.id,
          batchId: batch.id,
          qtyBase: line.qtyBase,
          sourceBillItemId,
        });
      }

      const created = await tx.purchaseReturn.create({
        data: {
          userId,
          distributorId,
          returnNumber: await nextReturnNumber(tx, userId),
          returnDate,
          reason,
          note: note?.trim() || null,
          status: 'PENDING',
          items: { create: lines },
        },
      });

      await syncProductStock(tx, [...new Set(lines.map((l) => l.productId))]);

      return tx.purchaseReturn.findUnique({ where: { id: created.id }, include: returnInclude() });
    });

  // Two returns saved in the same instant can race for the same PR number; retry once.
  try {
    return decorate(await attempt());
  } catch (err) {
    if (err.code === 'P2002') return decorate(await attempt());
    throw err;
  }
}

const MAX_PAGE_SIZE = 100;

/** `%` and `_` typed by the user are plain characters, not LIKE wildcards. */
function escapeLike(text) {
  return text.replace(/[\\%_]/g, '\\$&');
}

/**
 * Search text -> where clause over return number, medicine name and batch number.
 * "deplattcv" finds "Deplatt CV 20", and "pr 12" / "PR12" finds PR-0012.
 */
function searchClause(search) {
  const text = String(search ?? '').trim();
  if (!text) return null;
  const like = { contains: escapeLike(text), mode: 'insensitive' };
  const nameNormalized = text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const returnNo = /^pr[\s-]*0*(\d+)$/i.exec(text);
  return {
    OR: [
      { returnNumber: like },
      ...(returnNo ? [{ returnNumber: returnNumberOf(returnNo[1]) }] : []),
      { items: { some: { product: { name: like } } } },
      ...(nameNormalized.length >= 3 ? [{ items: { some: { product: { nameNormalized: { contains: nameNormalized } } } } }] : []),
      { items: { some: { batch: { batchNumber: like } } } },
    ],
  };
}

/**
 * Returns, newest first. distributorId, status and search all combine.
 * With `limit` one page is sent (starting at `offset`); without it every match is, which
 * is what app builds from before paging expect.
 *   total  - returns matching all the filters
 *   totals - pending/credited summary of the distributor (or of the whole shop when none
 *            is given). It deliberately ignores status and search.
 */
async function listReturns(userId, { distributorId, status, search, limit, offset, includeDeleted } = {}) {
  const scope = { userId };
  if (!includeDeleted) scope.isDeleted = false;
  if (distributorId) scope.distributorId = distributorId;

  const where = { ...scope };
  if (status) {
    if (!STATUSES.includes(status)) throw fail(400, 'INVALID_STATUS', `Status must be one of: ${STATUSES.join(', ')}`);
    where.status = status;
  }
  const matching = searchClause(search);
  if (matching) where.AND = [matching];

  const take = parseInt(limit, 10);
  const paged = take > 0;
  const skip = Math.max(0, parseInt(offset, 10) || 0);

  const [rows, total, totals] = await Promise.all([
    prisma.purchaseReturn.findMany({
      where,
      include: returnInclude(),
      // id last: returns saved on the same date must not swap places between pages
      orderBy: [{ returnDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      ...(paged && { take: Math.min(take, MAX_PAGE_SIZE), skip }),
    }),
    prisma.purchaseReturn.count({ where }),
    returnTotals(userId, scope),
  ]);

  return { returns: rows.map(decorate), total, totals };
}

async function returnTotals(userId, scope) {
  const [pendingCount, creditedCount, credit] = await Promise.all([
    prisma.purchaseReturn.count({ where: { ...scope, status: 'PENDING' } }),
    prisma.purchaseReturn.count({ where: { ...scope, status: 'CREDITED' } }),
    // Summed over credit notes, so a note that covers several returns counts once
    prisma.creditNote.aggregate({
      where: { userId, isDeleted: false, returns: { some: { ...scope, status: 'CREDITED' } } },
      _sum: { creditedAmount: true },
    }),
  ]);
  return { pendingCount, creditedCount, credited: round2(credit._sum.creditedAmount || 0) };
}

async function getReturn(userId, returnId) {
  return decorate(await findOwnedReturn(prisma, userId, returnId));
}

/**
 * Distributor gave credit for one or more PENDING returns (same distributor) with ONE
 * credit note. The user enters the amount (required) and credit note no. (optional).
 * Creates CreditNote + its Payment (credit_note) allocated with planFifo, exactly like a
 * payment recorded on the same date, and flips every return to CREDITED. Atomic.
 * data: { returnIds: [..], creditedAmount, creditNoteNumber?, creditDate?, note? }
 */
async function createCreditNote(userId, data = {}) {
  const returnIds = [...new Set((Array.isArray(data.returnIds) ? data.returnIds : []).filter(Boolean))];
  if (returnIds.length === 0) throw fail(400, 'RETURNS_REQUIRED', 'Kam se kam ek pending return chuniye', { field: 'returnIds' });

  const amount = round2(parseFloat(data.creditedAmount));
  if (!(amount > 0)) throw fail(400, 'INVALID_AMOUNT', MESSAGES.AMOUNT_REQUIRED, { field: 'creditedAmount' });
  const creditDate = parseDate(data.creditDate, 'creditDate');
  if (isFutureIst(creditDate)) throw fail(400, 'FUTURE_CREDIT_DATE', MESSAGES.FUTURE_CREDIT_DATE, { field: 'creditDate' });
  const creditNoteNumber = (data.creditNoteNumber ?? data.referenceNumber)?.toString().trim() || null;

  const returns = await prisma.purchaseReturn.findMany({
    where: { id: { in: returnIds }, userId, isDeleted: false },
    select: { id: true, returnNumber: true, distributorId: true, status: true },
  });
  if (returns.length !== returnIds.length) throw fail(404, 'NOT_FOUND', 'Purchase return not found');
  const notPending = returns.filter((r) => r.status !== 'PENDING');
  if (notPending.length) {
    throw fail(409, 'NOT_PENDING', `${notPending.map((r) => r.returnNumber).join(', ')} pending nahi hai. Sirf pending return credit ho sakta hai.`);
  }
  const distributorIds = new Set(returns.map((r) => r.distributorId));
  if (distributorIds.size !== 1) throw fail(400, 'MIXED_DISTRIBUTORS', 'Ek credit note me sirf ek distributor ke returns ho sakte hain');
  const [distributorId] = distributorIds;
  await assertDistributor(prisma, userId, distributorId);

  const targets = await ledgerService.getAllocationTargets(distributorId, { paymentDate: creditDate });
  const plan = planFifo(amount, creditDate, targets).allocations;
  const numbers = returns.map((r) => r.returnNumber).sort().join(', ');

  const note = await prisma.$transaction(async (tx) => {
    const created = await tx.creditNote.create({
      data: {
        userId,
        distributorId,
        creditNoteNumber,
        creditDate,
        creditedAmount: amount,
        note: data.note?.trim() || null,
      },
    });

    // Status guard inside the transaction: a double tap cannot credit twice.
    const flip = await tx.purchaseReturn.updateMany({
      where: { id: { in: returnIds }, userId, isDeleted: false, status: 'PENDING' },
      data: { status: 'CREDITED', creditNoteId: created.id },
    });
    if (flip.count !== returnIds.length) throw fail(409, 'NOT_PENDING', 'Koi return abhi abhi credit/reject ho gaya. Refresh karein.');

    const payment = await tx.payment.create({
      data: {
        userId,
        distributorId,
        amount,
        paymentMethod: 'credit_note',
        paymentDate: creditDate,
        paymentStatus: 'success',
        referenceNumber: creditNoteNumber,
        notes: `Purchase return ${numbers}`,
        creditNoteId: created.id,
      },
    });
    if (plan.length > 0) {
      await tx.paymentAllocation.createMany({
        data: plan.map((a) => ({
          paymentId: payment.id,
          billId: a.billId || null,
          allocationType: a.allocationType,
          allocatedAmount: round2(a.allocatedAmount),
        })),
      });
    }
    return tx.creditNote.findUnique({ where: { id: created.id }, include: creditNoteInclude() });
  });

  return note;
}

/** Mark as Credited for one return: a credit note covering just that return. */
async function markCredited(userId, returnId, data = {}) {
  await findOwnedReturn(prisma, userId, returnId);
  await createCreditNote(userId, { ...data, returnIds: [returnId] });
  return getReturn(userId, returnId);
}

async function getCreditNote(userId, creditNoteId) {
  const note = await prisma.creditNote.findFirst({
    where: { id: creditNoteId, userId, isDeleted: false },
    include: { ...creditNoteInclude(), distributor: { select: { id: true, name: true } } },
  });
  if (!note) throw fail(404, 'NOT_FOUND', 'Credit note not found');
  return note;
}

/**
 * Undo a credit note (entered wrong). Soft delete; its ledger line is archived and the
 * returns go back to PENDING so they can be credited again. Stock does not move.
 */
async function deleteCreditNote(userId, creditNoteId) {
  const note = await getCreditNote(userId, creditNoteId);
  await prisma.$transaction(async (tx) => {
    const flip = await tx.creditNote.updateMany({
      where: { id: note.id, userId, isDeleted: false },
      data: { isDeleted: true, deletedAt: clock.now() },
    });
    if (flip.count !== 1) throw fail(404, 'NOT_FOUND', 'Credit note not found');
    await tx.purchaseReturn.updateMany({
      where: { creditNoteId: note.id, userId, isDeleted: false },
      data: { status: 'PENDING', creditNoteId: null },
    });
    await archiveCreditPayment(tx, note.payment);
  });
  return { id: note.id, deleted: true };
}

async function archiveCreditPayment(tx, payment) {
  if (!payment || payment.isArchived) return;
  await tx.paymentAllocation.deleteMany({ where: { paymentId: payment.id } });
  await tx.payment.update({ where: { id: payment.id }, data: { isArchived: true, archivedAt: clock.now() } });
}

/**
 * Distributor refused. Goods stay out of stock unless the user says they came back
 * (restock: true), in which case the qty goes back onto the same batches.
 */
async function markRejected(userId, returnId, data = {}) {
  const ret = await findOwnedReturn(prisma, userId, returnId);
  if (ret.status !== 'PENDING') throw fail(409, 'NOT_PENDING', 'Sirf pending return reject ho sakta hai');

  const updated = await prisma.$transaction(async (tx) => {
    const flip = await tx.purchaseReturn.updateMany({
      where: { id: ret.id, userId, isDeleted: false, status: 'PENDING' },
      data: {
        status: 'REJECTED',
        rejectedAt: clock.now(),
        ...(data.note !== undefined && { note: data.note?.trim() || ret.note }),
      },
    });
    if (flip.count !== 1) throw fail(409, 'NOT_PENDING', 'Sirf pending return reject ho sakta hai');
    if (data.restock) await restoreStock(tx, ret.items);
    return tx.purchaseReturn.findUnique({ where: { id: ret.id }, include: returnInclude() });
  });
  return decorate(updated);
}

async function restoreStock(tx, items) {
  for (const it of items) {
    await tx.productBatch.update({
      where: { id: it.batchId },
      data: { quantityBase: { increment: it.qtyBase }, isArchived: false },
    });
    if (it.sourceBillItemId) {
      const billItem = await tx.billItem.findUnique({
        where: { id: it.sourceBillItemId },
        select: { id: true, remainingQty: true, quantity: true, archiveReason: true },
      });
      if (billItem) {
        const packSize = it.product?.packSize || 1;
        const before = billItem.remainingQty != null ? billItem.remainingQty : 0;
        await tx.billItem.update({
          where: { id: billItem.id },
          data: {
            remainingQty: round3(Math.min(billItem.quantity, before + it.qtyBase / packSize)),
            ...(billItem.archiveReason === 'returned' && { expiryStatus: 'active', archiveReason: null, archivedAt: null }),
          },
        });
      }
    }
  }
  await syncProductStock(tx, [...new Set(items.map((i) => i.productId))]);
}

/**
 * Soft delete (entered by mistake). Undoes the return's effects:
 *   - stock goes back to the batches (not for REJECTED: the user chose then),
 *   - a credit note that covers only this return is deleted too (its ledger line is
 *     archived). A credit note shared with other returns must be deleted first, since
 *     its single total can't be split.
 */
async function deleteReturn(userId, returnId, { restock = true } = {}) {
  const ret = await findOwnedReturn(prisma, userId, returnId);
  const note = ret.creditNote && !ret.creditNote.isDeleted ? ret.creditNote : null;
  if (note && note.returns.some((r) => r.id !== ret.id)) {
    throw fail(
      409,
      'CREDIT_NOTE_SHARED',
      `Is return ka credit note ${note.returns.map((r) => r.returnNumber).join(', ')} ke saath hai. Pehle credit note delete karein.`,
      { creditNoteId: note.id }
    );
  }

  await prisma.$transaction(async (tx) => {
    const flip = await tx.purchaseReturn.updateMany({
      where: { id: ret.id, userId, isDeleted: false },
      data: { isDeleted: true, deletedAt: clock.now() },
    });
    if (flip.count !== 1) throw fail(404, 'NOT_FOUND', 'Purchase return not found');

    if (ret.status !== 'REJECTED' && restock) await restoreStock(tx, ret.items);

    if (note) {
      await tx.creditNote.update({ where: { id: note.id }, data: { isDeleted: true, deletedAt: clock.now() } });
      await archiveCreditPayment(tx, note.payment);
    }
  });

  return { id: ret.id, deleted: true };
}

/**
 * Batch picker for the return screen. Any batch with stock can be returned.
 * Batches bought from `distributorId` (via the bill that created them) come first.
 */
async function getReturnableBatches(userId, { distributorId, productId, q } = {}) {
  const where = {
    isArchived: false,
    quantityBase: { gt: 0 },
    product: {
      userId,
      isActive: true,
      ...(q ? { name: { contains: String(q), mode: 'insensitive' } } : {}),
    },
    ...(productId ? { productId } : {}),
  };
  const batches = await prisma.productBatch.findMany({
    where,
    include: {
      product: { select: { id: true, name: true, packSize: true, packLabel: true, baseUnit: true } },
      sourceBillItem: { select: { id: true, bill: { select: { distributorId: true, invoiceNumber: true } } } },
    },
    take: 300,
  });

  return batches
    .map((b) => ({
      id: b.id,
      batchId: b.id,
      productId: b.product.id,
      productName: b.product.name,
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate,
      quantityBase: round3(b.quantityBase),
      quantityLabel: formatQuantity(b.quantityBase, b.product),
      packSize: b.product.packSize,
      packLabel: b.product.packLabel,
      baseUnit: b.product.baseUnit,
      purchaseRate: b.purchaseRate,
      fromInvoice: b.sourceBillItem?.bill?.invoiceNumber || null,
      fromThisDistributor: !!distributorId && b.sourceBillItem?.bill?.distributorId === distributorId,
      createdAt: b.createdAt,
    }))
    .sort((a, b) => {
      if (a.fromThisDistributor !== b.fromThisDistributor) return a.fromThisDistributor ? -1 : 1;
      return compareFefo(a, b);
    })
    .slice(0, 100);
}

const REASON_LABELS = {
  NEAR_EXPIRY: 'Near expiry', EXPIRED: 'Expired', NON_MOVING: 'Non-moving', DAMAGED: 'Damaged', WRONG_ITEM: 'Wrong item',
  EXCESS: 'Excess', RATE_DIFF: 'Rate difference', RECALL: 'Company recall', OTHER: 'Other',
};

/** Return slip with the shop's name and logo as they were when the return was made. */
async function buildReturnPdf(userId, returnId) {
  const ret = await getReturn(userId, returnId);
  const branding = await brandingService.brandingAt(userId, ret.createdAt);
  const buffer = await pdfService.buildPdf({
    branding,
    title: `Purchase Return ${ret.returnNumber}`,
    subtitle: `Date: ${formatIstDDMMYYYY(ret.returnDate)}  |  Reason: ${REASON_LABELS[ret.reason] || ret.reason}`,
    details: [
      ['To', [ret.distributor?.name, ret.distributor?.phone].filter(Boolean).join(', ')],
      ['Note', ret.note],
    ],
    columns: [
      { key: 'product', header: 'Product', w: 42 },
      { key: 'batch', header: 'Batch', w: 20 },
      { key: 'expiry', header: 'Expiry', type: 'date', w: 16 },
      { key: 'qty', header: 'Qty', w: 22 },
    ],
    sections: [{
      rows: ret.items.map((it) => ({
        product: it.product?.name, batch: it.batch?.batchNumber, expiry: it.batch?.expiryDate, qty: it.qtyLabel,
      })),
    }],
  });
  return { buffer, fileName: `${pdfService.fileSlug(branding.shopName)}_Return_${ret.returnNumber}.pdf` };
}

module.exports = {
  buildReturnPdf,
  REASONS,
  STATUSES,
  createReturn,
  listReturns,
  getReturn,
  markCredited,
  createCreditNote,
  getCreditNote,
  deleteCreditNote,
  markRejected,
  deleteReturn,
  getReturnableBatches,
};
