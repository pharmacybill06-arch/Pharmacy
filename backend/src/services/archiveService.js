/**
 * Archive, never delete.
 *
 * Bills, bill items and sale invoices used to be hard-deleted. Now the DELETE routes call
 * these helpers: the full record (items, payment allocations, edit history, linked sale)
 * is copied into ArchivedRecord as JSON inside the same transaction, and only then is the
 * live row removed. So:
 *   - stock, ledger, exports and reports never see an archived bill (no query needs a
 *     filter), and
 *   - nothing is lost: every field is still in the database and can be restored.
 *
 * ArchivedRecord itself is insert-only. No route or service updates or deletes it.
 */

/** JSON-safe copy (Dates -> ISO strings, Decimals/BigInts -> strings). */
function snapshot(value) {
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

async function writeArchive(tx, { userId, entityType, entityId, data, reason }) {
  return tx.archivedRecord.create({
    data: { userId, entityType, entityId, data: snapshot(data), reason: reason || null },
  });
}

/**
 * Archive a whole bill (purchase bill or sale invoice). Caller does any stock reversal
 * first, in the same transaction. Returns the ArchivedRecord row.
 */
async function archiveBill(tx, { billId, reason = 'user_delete', entityType }) {
  const bill = await tx.bill.findUnique({
    where: { id: billId },
    include: { items: { include: { linePrice: true } }, allocations: true, editLogs: true, sale: true },
  });
  if (!bill) return null;
  const record = await writeArchive(tx, {
    userId: bill.userId,
    entityType: entityType || (bill.billType === 'sale' ? 'sale_invoice' : 'bill'),
    entityId: bill.id,
    data: bill,
    reason,
  });
  // Items, allocations and edit logs cascade with the bill; a linked Sale keeps its own
  // row (its billId is nulled by the relation), exactly as the old delete behaved.
  await tx.bill.delete({ where: { id: billId } });
  return record;
}

/** Archive one bill line item. */
async function archiveBillItem(tx, { itemId, reason = 'user_delete' }) {
  const item = await tx.billItem.findUnique({
    where: { id: itemId },
    include: { linePrice: true, bill: { select: { userId: true, invoiceNumber: true } } },
  });
  if (!item) return null;
  const record = await writeArchive(tx, {
    userId: item.bill.userId,
    entityType: 'bill_item',
    entityId: item.id,
    data: item,
    reason,
  });
  await tx.billItem.delete({ where: { id: itemId } });
  return record;
}

module.exports = { archiveBill, archiveBillItem, snapshot };
