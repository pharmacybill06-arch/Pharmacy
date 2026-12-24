/**
 * Purchase Return: stock leaves in the same transaction, never more than stock,
 * CREDITED return is a ledger credit the FIFO engine allocates like a payment,
 * every call scoped by userId.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const USER = 'user_returns';
const OTHER = 'user_intruder';
let distributorId;
let product;
let batchA;
let batchB;

async function makeProduct(userId, name, packSize = 10) {
  return h.prisma.product.create({
    data: { userId, name, nameNormalized: name.toLowerCase().replace(/\s+/g, ''), packSize, packLabel: 'strip', baseUnit: 'tablet' },
  });
}
async function makeBatch(productId, batchNumber, quantityBase, purchaseRate = 50) {
  return h.prisma.productBatch.create({
    data: { productId, batchNumber, batchNumberNormalized: batchNumber.toLowerCase(), quantityBase, purchaseRate },
  });
}
const qtyOf = async (id) => (await h.prisma.productBatch.findUnique({ where: { id } })).quantityBase;
const ledger = async () => (await h.api('GET', `/ledger/distributor/${distributorId}`)).body;

test.before(async () => {
  await h.startServer();
  await h.resetDb();
  await h.createUser(USER);
  await h.createUser(OTHER);
  h.clock.setNow(h.istInstant('2026-12-09T11:00:00'));

  const r = await h.saveBill(USER, { distributor: 'Return Pharma', invoiceNumber: 'RB-100', invoiceDate: '01-12-2026', grandTotal: 100 });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  distributorId = (await h.prisma.distributor.findFirst({ where: { userId: USER, name: 'Return Pharma' } })).id;

  product = await makeProduct(USER, 'Dolo 650');
  batchA = await makeBatch(product.id, 'DA01', 100); // 10 strips
  batchB = await makeBatch(product.id, 'DB02', 20);
});
test.after(h.stopServer);

test('ledger: bill 100, return 10 credited, payment 90 -> bill settled', async () => {
  let r = await h.api('POST', `/purchase-returns/user/${USER}`, {
    distributorId, reason: 'NEAR_EXPIRY', returnDate: '2026-12-05',
    items: [{ batchId: batchA.id, qtyBase: 2 }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const ret = r.body.purchaseReturn;
  assert.equal(ret.status, 'PENDING');
  assert.equal(ret.returnNumber, 'PR-0001');
  assert.equal(ret.creditedAmount, null, 'no amount at return time');
  assert.ok(!('expectedAmount' in ret));

  // amount is required on Mark as Credited
  r = await h.api('POST', `/purchase-returns/user/${USER}/${ret.id}/credit`, { creditDate: '2026-12-06' });
  assert.equal(r.status, 400);
  assert.equal(r.body.field, 'creditedAmount');

  r = await h.api('POST', `/purchase-returns/user/${USER}/${ret.id}/credit`, { creditedAmount: 10, creditDate: '2026-12-06', creditNoteNumber: 'CN-55' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.purchaseReturn.status, 'CREDITED');
  assert.equal(r.body.purchaseReturn.creditedAmount, 10);
  assert.equal(r.body.purchaseReturn.creditNote.creditNoteNumber, 'CN-55');
  const creditNoteId = r.body.purchaseReturn.creditNote.id;
  assert.deepEqual(
    r.body.purchaseReturn.creditNote.payment.allocations.map((a) => [a.allocationType, a.bill?.invoiceNumber, a.allocatedAmount]),
    [['bill', 'RB-100', 10]]
  );

  r = await h.api('POST', `/ledger/user/${USER}/distributor/${distributorId}/payments`, { amount: 90, paymentDate: '2026-12-07', mode: 'upi' });
  assert.equal(r.status, 201, JSON.stringify(r.body));

  const l = await ledger();
  const bill = l.bills.find((b) => b.invoiceNumber === 'RB-100');
  assert.equal(bill.paidAmount, 100);
  assert.equal(bill.status, 'paid');
  assert.equal(l.distributor.outstanding, 0);
  assert.equal(l.distributor.onAccountAvailable, 0);
  const creditRow = l.ledgerRows.find((x) => x.creditNoteId === creditNoteId);
  assert.equal(creditRow.particulars, 'Credit note CN-55 — purchase return PR-0001');
  assert.equal(creditRow.credit, 10);
});

test('save takes qty out of ProductBatch (partial ok) and Product.stock follows', async () => {
  // batchA started at 100, 2 went in the previous test
  assert.equal(await qtyOf(batchA.id), 98);
  const r = await h.api('POST', `/purchase-returns/user/${USER}`, {
    distributorId, reason: 'DAMAGED', items: [{ batchId: batchA.id, qtyBase: 30 }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await qtyOf(batchA.id), 68);
  const p = await h.prisma.product.findUnique({ where: { id: product.id } });
  assert.equal(p.stock, 68 + 20);
});

test('more than stock is refused and nothing moves (one transaction)', async () => {
  const before = [await qtyOf(batchA.id), await qtyOf(batchB.id)];
  const r = await h.api('POST', `/purchase-returns/user/${USER}`, {
    distributorId, reason: 'EXCESS',
    items: [{ batchId: batchA.id, qtyBase: 5 }, { batchId: batchB.id, qtyBase: 21 }],
  });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'INSUFFICIENT_STOCK');
  assert.equal(r.body.available, 20);
  assert.deepEqual([await qtyOf(batchA.id), await qtyOf(batchB.id)], before, 'first line must roll back too');
  const count = await h.prisma.purchaseReturn.count({ where: { userId: USER } });
  assert.equal(count, 2);
});

test('every call is scoped by userId', async () => {
  const mine = await h.prisma.purchaseReturn.findFirst({ where: { userId: USER, status: 'PENDING' } });
  const otherDist = await h.prisma.distributor.create({ data: { userId: OTHER, name: 'Other Dist' } });

  assert.equal((await h.api('GET', `/purchase-returns/user/${OTHER}/${mine.id}`)).status, 404);
  assert.equal((await h.api('POST', `/purchase-returns/user/${OTHER}/${mine.id}/credit`, { creditedAmount: 5 })).status, 404);
  assert.equal((await h.api('POST', `/purchase-returns/user/${OTHER}/${mine.id}/reject`, {})).status, 404);
  assert.equal((await h.api('DELETE', `/purchase-returns/user/${OTHER}/${mine.id}`)).status, 404);
  assert.equal((await h.api('GET', `/purchase-returns/user/${OTHER}`)).body.returns.length, 0);
  assert.equal((await h.api('GET', `/purchase-returns/user/${OTHER}/returnable-batches`)).body.batches.length, 0);

  // Someone else's batch, or my batch against someone else's distributor
  let r = await h.api('POST', `/purchase-returns/user/${OTHER}`, {
    distributorId: otherDist.id, reason: 'OTHER', items: [{ batchId: batchA.id, qtyBase: 1 }],
  });
  assert.equal(r.status, 404);
  r = await h.api('POST', `/purchase-returns/user/${USER}`, {
    distributorId: otherDist.id, reason: 'OTHER', items: [{ batchId: batchA.id, qtyBase: 1 }],
  });
  assert.equal(r.status, 404);
  assert.equal(await qtyOf(batchA.id), 68);
});

test('credit line is locked on the payment screens', async () => {
  const pay = await h.prisma.payment.findFirst({ where: { creditNoteId: { not: null } } });
  let r = await h.api('PUT', `/ledger/payments/${pay.id}`, { amount: 50 });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'RETURN_CREDIT_LOCKED');
  r = await h.api('POST', `/ledger/payments/${pay.id}/archive`, {});
  assert.equal(r.status, 409);
});

test('reject: only PENDING; restock puts goods back', async () => {
  const r0 = await h.api('POST', `/purchase-returns/user/${USER}`, {
    distributorId, reason: 'WRONG_ITEM', items: [{ batchId: batchB.id, qtyBase: 10 }],
  });
  assert.equal(await qtyOf(batchB.id), 10);
  const r = await h.api('POST', `/purchase-returns/user/${USER}/${r0.body.purchaseReturn.id}/reject`, { restock: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.purchaseReturn.status, 'REJECTED');
  assert.equal(await qtyOf(batchB.id), 20);
  const again = await h.api('POST', `/purchase-returns/user/${USER}/${r0.body.purchaseReturn.id}/credit`, { creditedAmount: 5 });
  assert.equal(again.status, 409);
});

test('soft delete of a credited return: stock back, credit archived, bill open again', async () => {
  const credited = await h.prisma.purchaseReturn.findFirst({ where: { userId: USER, status: 'CREDITED' } });
  const before = await qtyOf(batchA.id);
  const r = await h.api('DELETE', `/purchase-returns/user/${USER}/${credited.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await qtyOf(batchA.id), before + 2);
  const row = await h.prisma.purchaseReturn.findUnique({ where: { id: credited.id } });
  assert.equal(row.isDeleted, true, 'soft delete only');
  const pay = await h.prisma.payment.findFirst({ where: { creditNoteId: credited.creditNoteId } });
  assert.equal(pay.isArchived, true);
  assert.equal((await h.prisma.creditNote.findUnique({ where: { id: credited.creditNoteId } })).isDeleted, true);
  const l = await ledger();
  assert.equal(l.bills.find((b) => b.invoiceNumber === 'RB-100').balance, 10);
  assert.equal(l.distributor.outstanding, 10);
  const list = (await h.api('GET', `/purchase-returns/user/${USER}`)).body.returns;
  assert.ok(!list.some((x) => x.id === credited.id));
});

test('one credit note for several pending returns: one total, one ledger line, shared rules', async () => {
  const mk = async (qty) => (await h.api('POST', `/purchase-returns/user/${USER}`, {
    distributorId, reason: 'EXPIRED', items: [{ batchId: batchA.id, qtyBase: qty }],
  })).body.purchaseReturn;
  const a = await mk(1);
  const b = await mk(1);
  const l0 = await ledger();

  // mixed distributors refused
  const otherDist = await h.prisma.distributor.create({ data: { userId: USER, name: 'Second Dist' } });
  const c = (await h.api('POST', `/purchase-returns/user/${USER}`, {
    distributorId: otherDist.id, reason: 'EXPIRED', items: [{ batchId: batchA.id, qtyBase: 1 }],
  })).body.purchaseReturn;
  let r = await h.api('POST', `/purchase-returns/user/${USER}/credit-notes`, { returnIds: [a.id, c.id], creditedAmount: 7 });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'MIXED_DISTRIBUTORS');
  // other user can't credit my returns
  r = await h.api('POST', `/purchase-returns/user/${OTHER}/credit-notes`, { returnIds: [a.id], creditedAmount: 7 });
  assert.equal(r.status, 404);

  r = await h.api('POST', `/purchase-returns/user/${USER}/credit-notes`, {
    returnIds: [a.id, b.id], creditedAmount: 7, creditNoteNumber: 'CN-MULTI', creditDate: '2026-12-08',
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.creditNote.creditedAmount, 7);
  assert.deepEqual(r.body.creditNote.returns.map((x) => x.returnNumber).sort(), [a.returnNumber, b.returnNumber].sort());
  const noteId = r.body.creditNote.id;

  const l1 = await ledger();
  assert.equal(l1.distributor.outstanding, round2(l0.distributor.outstanding - 7));
  const rows = l1.ledgerRows.filter((x) => x.creditNoteId === noteId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].credit, 7);

  // list total counts the note once
  const list = (await h.api('GET', `/purchase-returns/user/${USER}?status=CREDITED`)).body;
  assert.equal(list.totals.credited, 7);
  assert.equal(list.returns.filter((x) => x.creditNote?.id === noteId).length, 2);

  // can't delete one return of a shared note; deleting the note puts both back to PENDING
  r = await h.api('DELETE', `/purchase-returns/user/${USER}/${a.id}`);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'CREDIT_NOTE_SHARED');
  r = await h.api('DELETE', `/purchase-returns/user/${USER}/credit-notes/${noteId}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const back = await h.prisma.purchaseReturn.findMany({ where: { id: { in: [a.id, b.id] } } });
  assert.deepEqual(back.map((x) => [x.status, x.creditNoteId]), [['PENDING', null], ['PENDING', null]]);
  assert.equal((await ledger()).distributor.outstanding, l0.distributor.outstanding);
});

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

test('expiry panel: no return window, old Return action retired, batch link for prefill', async () => {
  const r = await h.saveBill(USER, {
    distributor: 'Return Pharma', invoiceNumber: 'EXP-1', invoiceDate: '01-12-2026', grandTotal: 500,
    items: [{ name: 'Azee 500', batchNumber: 'AZ1', expiryDate: '01/27', quantity: 2, rate: 100, humanVerified: true }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const w = (await h.api('GET', `/expiry/user/${USER}/window?windowDays=120`)).body;
  const item = w.items.find((i) => i.batchNumber === 'AZ1');
  assert.ok(item, JSON.stringify(w));
  assert.equal(item.returnEligible, true);
  assert.equal(item.distributorId, distributorId);
  assert.equal(item.suggestedReturnReason, 'NEAR_EXPIRY');

  const old = await h.api('PATCH', `/expiry/items/${item.id}/action`, { action: 'returned' });
  assert.equal(old.status, 410);

  assert.ok(item.batchId, 'expiry row must carry its ProductBatch id');
  {
    const ret = await h.api('POST', `/purchase-returns/user/${USER}`, {
      distributorId, reason: 'NEAR_EXPIRY', items: [{ batchId: item.batchId, qtyBase: item.batchQtyBase, sourceBillItemId: item.id }],
    });
    assert.equal(ret.status, 201, JSON.stringify(ret.body));
    const w2 = (await h.api('GET', `/expiry/user/${USER}/window?windowDays=120`)).body;
    assert.ok(!w2.items.some((i) => i.id === item.id), 'fully returned line leaves the panel');
  }
});

test('list: distributor + status + search filter on the server, summary, paging', async () => {
  const U = 'user_return_list';
  await h.createUser(U);
  const mkDist = (name) => h.prisma.distributor.create({ data: { userId: U, name } });
  const [bhalla, verma] = [await mkDist('Bhalla'), await mkDist('Verma')];
  const deplatt = await makeProduct(U, 'Deplatt CV 20');
  const dolo = await makeProduct(U, 'Dolo 650');
  const depBatch = await makeBatch(deplatt.id, 'DPX_77', 1000);
  const doloBatch = await makeBatch(dolo.id, 'DL01', 1000);

  const make = async (distributor, batch) => {
    const r = await h.api('POST', `/purchase-returns/user/${U}`, {
      distributorId: distributor.id, reason: 'EXPIRED', returnDate: '2026-12-05', items: [{ batchId: batch.id, qtyBase: 10 }],
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.purchaseReturn;
  };
  const b1 = await make(bhalla, depBatch); // PR-0001
  const b2 = await make(bhalla, doloBatch); // PR-0002
  const b3 = await make(bhalla, depBatch); // PR-0003
  await make(verma, depBatch); // PR-0004
  let r = await h.api('POST', `/purchase-returns/user/${U}/credit-notes`, { returnIds: [b1.id, b2.id], creditedAmount: 250 });
  assert.equal(r.status, 201, JSON.stringify(r.body));

  const list = async (q = {}) => {
    const res = await h.api('GET', `/purchase-returns/user/${U}?${new URLSearchParams(q)}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  const numbers = (body) => body.returns.map((x) => x.returnNumber).sort();
  const ALL_DEPLATT = ['PR-0001', 'PR-0003', 'PR-0004'];

  assert.deepEqual(numbers(await list({ search: 'deplatt' })), ALL_DEPLATT);
  assert.deepEqual(numbers(await list({ search: 'DeplattCV' })), ALL_DEPLATT, 'spacing does not matter');
  assert.deepEqual(numbers(await list({ search: 'dpx_77' })), ALL_DEPLATT, 'batch number');
  assert.deepEqual(numbers(await list({ search: 'PR-0002' })), ['PR-0002']);
  assert.deepEqual(numbers(await list({ search: 'pr 2' })), ['PR-0002']);
  assert.deepEqual(numbers(await list({ search: '%' })), [], 'wildcards are plain text');
  assert.deepEqual(numbers(await list({ search: 'D_LO' })), []);
  assert.deepEqual(numbers(await list({ distributorId: bhalla.id, search: 'deplatt' })), ['PR-0001', 'PR-0003']);

  const all3 = await list({ distributorId: bhalla.id, status: 'PENDING', search: 'deplatt' });
  assert.deepEqual(numbers(all3), [b3.returnNumber]);
  assert.equal(all3.total, 1);
  // One credit note over two returns: two returns, its amount once. Status/search don't move it.
  assert.deepEqual(all3.totals, { pendingCount: 1, creditedCount: 2, credited: 250 });
  assert.deepEqual((await list({ distributorId: verma.id })).totals, { pendingCount: 1, creditedCount: 0, credited: 0 });

  // Paging: same date on every row, still no row repeated or lost
  const seen = [];
  for (let offset = 0; offset < 4; offset += 1) {
    const page = await list({ limit: 1, offset });
    assert.equal(page.returns.length, 1);
    assert.equal(page.total, 4);
    seen.push(page.returns[0].returnNumber);
  }
  assert.deepEqual(seen.sort(), ['PR-0001', 'PR-0002', 'PR-0003', 'PR-0004']);
  assert.equal((await list({ limit: 1, offset: 4 })).returns.length, 0);
  assert.equal((await list()).returns.length, 4, 'no limit: everything, for older app builds');

  // Another shop's distributor id is refused
  const other = await h.api('GET', `/purchase-returns/user/${OTHER}?distributorId=${bhalla.id}`, undefined, { as: OTHER });
  assert.equal(other.status, 404);
});
