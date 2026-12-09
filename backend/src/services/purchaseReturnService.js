const prisma = require('../models/prisma');
const clock = require('../utils/clock');
const { isFutureIst } = require('../utils/istDate');
const { round3, syncProductStock, compareFefo, formatQuantity } = require('./batchService');
const { planFifo } = require('./allocationEngine');
const ledgerService = require('./ledgerService');

/**
 * Purchase Return — goods sent back to a distributor.
 *
 * Rules:
 *   - Every read and write is scoped by userId (distributor, product, batch, bill item).
 *   - Saving a return takes the qty out of ProductBatch stock in the SAME transaction.
 *     Partial qty is fine; more than the batch holds is refused (a return can never push
 *     stock negative, unlike a counter sale).
 *   - Any batch can be returned, at any time. No expiry-window condition.
 *   - "Mark as Credited" creates a ledger credit line: a Payment row with
 *     paymentMethod 'credit_note' and purchaseReturnId set, allocated by the same FIFO
 *     engine (planFifo) as a real payment. So bill 100, return credit 10, payment 90
 *     settles the bill.
 *   - Soft delete only. Deleting puts the stock back and archives the credit line.
 */

const REASONS = ['NEAR_EXPIRY', 'EXPIRED', 'NON_MOVING', 'DAMAGED', 'WRONG_ITEM', 'EXCESS', 'RATE_DIFF', 'RECALL', 'OTHER'];
const STATUSES = ['PENDING', 'CREDITED', 'REJECTED'];

const MESSAGES = {
  FUTURE_DATE: 'Return ki date future me nahi ho sakti',
  FUTURE_CREDIT_DATE: 'Credit ki date future me nahi ho sakti',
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
    creditPayment: {
      select: {
        id: true, amount: true, paymentDate: true, referenceNumber: true, isArchived: true,
        allocations: { select: { allocationType: true, billId: true, allocatedAmount: true, bill: { select: { invoiceNumber: true } } } },
      },
    },
  };
}

function decorate(ret) {
  if (!ret) return ret;
  return {
    ...ret,
    items: ret.items.map((it) => ({
      ...it,
      qtyLabel: formatQuantity(it.qtyBase, it.product || {}),
    })),
  };
}

async function nextReturnNumber(tx, userId) {
  const count = await tx.purchaseReturn.count({ where: { userId } });
  return `PR-${String(count + 1).padStart(4, '0')}`;
}

/**
 * Create a return and take its qty out of stock, atomically.
 * data: { distributorId, returnDate?, reason, note?, expectedAmount?,
 *         items: [{ batchId, qtyBase, rate?, expectedValue?, sourceBillItemId? }] }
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
      if (raw.expectedValue != null) prev.expectedValue = round2((prev.expectedValue || 0) + Number(raw.expectedValue));
    } else {
      byBatch.set(raw.batchId, {
        batchId: raw.batchId,
        qtyBase: qty,
        rate: raw.rate != null && raw.rate !== '' ? Number(raw.rate) : undefined,
        expectedValue: raw.expectedValue != null && raw.expectedValue !== '' ? Number(raw.expectedValue) : undefined,
        sourceBillItemId: raw.sourceBillItemId || null,
      });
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
        const rate = line.rate !== undefined && !isNaN(line.rate) ? line.rate : batch.purchaseRate ?? null;
        const expectedValue =
          line.expectedValue !== undefined && !isNaN(line.expectedValue)
            ? round2(line.expectedValue)
            : round2(rate ? (line.qtyBase / packSize) * rate : 0);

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
          rate,
          expectedValue,
          sourceBillItemId,
        });
      }

      const itemsTotal = round2(lines.reduce((s, l) => s + l.expectedValue, 0));
      const expectedAmount =
        data.expectedAmount != null && data.expectedAmount !== '' && !isNaN(Number(data.expectedAmount))
          ? round2(Number(data.expectedAmount))
          : itemsTotal;
      if (expectedAmount < 0) throw fail(400, 'INVALID_AMOUNT', 'Expected amount negative nahi ho sakta');

      const created = await tx.purchaseReturn.create({
        data: {
          userId,
          distributorId,
          returnNumber: await nextReturnNumber(tx, userId),
          returnDate,
          reason,
          note: note?.trim() || null,
          expectedAmount,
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

async function listReturns(userId, { distributorId, status, includeDeleted } = {}) {
  const where = { userId };
  if (!includeDeleted) where.isDeleted = false;
  if (distributorId) where.distributorId = distributorId;
  if (status) {
    if (!STATUSES.includes(status)) throw fail(400, 'INVALID_STATUS', `Status must be one of: ${STATUSES.join(', ')}`);
    where.status = status;
  }
  const rows = await prisma.purchaseReturn.findMany({
    where,
    include: returnInclude(),
    orderBy: [{ returnDate: 'desc' }, { createdAt: 'desc' }],
  });

  const totals = rows.reduce(
    (acc, r) => {
      if (r.status === 'PENDING') acc.pendingExpected = round2(acc.pendingExpected + r.expectedAmount);
      if (r.status === 'CREDITED') acc.credited = round2(acc.credited + (r.creditedAmount || 0));
      return acc;
    },
    { pendingExpected: 0, credited: 0 }
  );

  return { returns: rows.map(decorate), totals };
}

async function getReturn(userId, returnId) {
  return decorate(await findOwnedReturn(prisma, userId, returnId));
}

/**
 * Distributor gave credit. Creates the ledger credit line (Payment, credit_note) and
 * allocates it with planFifo, exactly like a payment recorded on the same date.
 * data: { creditedAmount, creditDate?, referenceNumber?, note? }
 */
async function markCredited(userId, returnId, data = {}) {
  const ret = await findOwnedReturn(prisma, userId, returnId);
  if (ret.status !== 'PENDING') throw fail(409, 'NOT_PENDING', `Ye return ${ret.status.toLowerCase()} hai, sirf pending return credit ho sakta hai`);

  const amount = round2(parseFloat(data.creditedAmount));
  if (!(amount > 0)) {
    throw fail(400, 'INVALID_AMOUNT', 'Credited amount 0 se zyada hona chahiye. Credit nahi mila to Reject karein.', {
      field: 'creditedAmount',
    });
  }
  const creditDate = parseDate(data.creditDate, 'creditDate');
  if (isFutureIst(creditDate)) throw fail(400, 'FUTURE_CREDIT_DATE', MESSAGES.FUTURE_CREDIT_DATE, { field: 'creditDate' });

  const targets = await ledgerService.getAllocationTargets(ret.distributorId, { paymentDate: creditDate });
  const plan = planFifo(amount, creditDate, targets).allocations;

  const updated = await prisma.$transaction(async (tx) => {
    // Status guard inside the transaction: a double tap cannot credit twice.
    const flip = await tx.purchaseReturn.updateMany({
      where: { id: ret.id, userId, isDeleted: false, status: 'PENDING' },
      data: {
        status: 'CREDITED',
        creditedAmount: amount,
        creditedAt: creditDate,
        ...(data.note !== undefined && { note: data.note?.trim() || ret.note }),
      },
    });
    if (flip.count !== 1) throw fail(409, 'ALREADY_CREDITED', 'Ye return pehle se credited hai');

    const payment = await tx.payment.create({
      data: {
        userId,
        distributorId: ret.distributorId,
        amount,
        paymentMethod: 'credit_note',
        paymentDate: creditDate,
        paymentStatus: 'success',
        referenceNumber: data.referenceNumber?.trim() || ret.returnNumber,
        notes: `Purchase return ${ret.returnNumber}`,
        purchaseReturnId: ret.id,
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
    return tx.purchaseReturn.findUnique({ where: { id: ret.id }, include: returnInclude() });
  });

  return decorate(updated);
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
 *   - stock goes back to the batches (unless it was REJECTED and already restocked —
 *     a rejected return keeps whatever the user chose then, so stock is left alone),
 *   - the ledger credit line is archived and its allocations cleared.
 */
async function deleteReturn(userId, returnId, { restock = true } = {}) {
  const ret = await findOwnedReturn(prisma, userId, returnId);

  await prisma.$transaction(async (tx) => {
    const flip = await tx.purchaseReturn.updateMany({
      where: { id: ret.id, userId, isDeleted: false },
      data: { isDeleted: true, deletedAt: clock.now() },
    });
    if (flip.count !== 1) throw fail(404, 'NOT_FOUND', 'Purchase return not found');

    if (ret.status !== 'REJECTED' && restock) await restoreStock(tx, ret.items);

    if (ret.creditPayment && !ret.creditPayment.isArchived) {
      await tx.paymentAllocation.deleteMany({ where: { paymentId: ret.creditPayment.id } });
      await tx.payment.update({
        where: { id: ret.creditPayment.id },
        data: { isArchived: true, archivedAt: clock.now() },
      });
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

module.exports = {
  REASONS,
  STATUSES,
  createReturn,
  listReturns,
  getReturn,
  markCredited,
  markRejected,
  deleteReturn,
  getReturnableBatches,
};
