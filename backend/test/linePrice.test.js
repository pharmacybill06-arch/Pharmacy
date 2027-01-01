/**
 * Prices read off a purchase bill: line math, user total, net rate, measure-only storage
 * and the 14 day report. The user's acceptance tests, over HTTP where a route exists.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const h = require('./helpers');
const { withAmountBasis, checkLine, netRate, rateSummary, costSummary, checkBillTotal, mrpWarning } = require('../src/utils/linePrice');

const USER = 'user_price';
const OTHER = 'user_price_other';

// Aryan bill E042726-A0912300. OLD MRP is printed beside the MRP and is higher.
const DEPLATT = { mrp: 112.4, rate: 85.64, discountPercent: 4, schemePercent: 0, gstPercent: 5, lineAmount: 172.65 };
const XYLOCAINE = { mrp: 58.05, rate: 44.23, discountPercent: 4, schemePercent: 0, gstPercent: 5, lineAmount: 178.33 };

/** A line as the app sends it: what the AI read + what is on screen now. */
function scanned({ name, batchNumber, quantity, freeQuantity = 0, read, now = read, nowQty = quantity, nowFree = freeQuantity }) {
  return {
    name, batchNumber, expiryDate: '12/28', quantity: nowQty, freeQuantity: nowFree,
    linePrice: now, linePriceRead: { ...read, quantity, freeQuantity },
  };
}

// Today in IST: the report window is relative to the real clock
const TODAY = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10).split('-').reverse().join('-');
let seq = 0;
async function save(items, extra = {}) {
  const r = await h.saveBill(extra.user || USER, {
    distributor: 'Aryan Pharma', invoiceNumber: `INV-${++seq}`, invoiceDate: TODAY, ...extra, items,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return h.prisma.bill.findUnique({
    where: { id: r.body.bill.id }, include: { items: { include: { linePrice: true }, orderBy: { serialNumber: 'asc' } } },
  });
}
const report = async (user = USER) => (await h.api('GET', `/bills/user/${user}/price-check-report`)).body.report;

test.before(async () => {
  await h.startServer();
  await h.resetDb();
  await h.createUser(USER);
  await h.createUser(OTHER);
});
test.after(h.stopServer);

test('the three copies of utils/linePrice.js are the same code', () => {
  const body = (p) => fs.readFileSync(path.join(__dirname, '../..', p), 'utf8').replace(/\n(module\.exports = |export )\{[^}]*\};\s*$/, '');
  const server = body('backend/src/utils/linePrice.js');
  assert.ok(!server.includes('module.exports'));
  assert.equal(body('frontend/utils/linePrice.js'), server);
  assert.equal(body('my-react-app/src/utils/linePrice.js'), server);
});

test('Aryan lines pass', () => {
  assert.equal(checkLine({ ...DEPLATT, quantity: 2 }).status, 'pass');
  assert.equal(checkLine({ ...XYLOCAINE, quantity: 4 }).status, 'pass');
});

test('total 351 matches, 339 shows ₹12 ka farak, blank stays blank', () => {
  const lines = [DEPLATT, XYLOCAINE];
  assert.equal(checkBillTotal(lines, '351').state, 'match');
  const off = checkBillTotal(lines, '339');
  assert.equal(off.state, 'diff');
  assert.match(off.text, /^₹12 ka farak/);
  assert.equal(checkBillTotal(lines, '').state, 'blank');
});

test('5+1 at ₹100, 4% discount, 5% GST: amount ₹504, net ₹84', () => {
  const line = { quantity: 5, freeQuantity: 1, mrp: 140, rate: 100, discountPercent: 4, gstPercent: 5, lineAmount: 504 };
  const check = checkLine(line);
  assert.equal(check.status, 'pass');
  assert.equal(check.expected, 504);
  assert.equal(netRate(line), 84);
  assert.equal(netRate(line, { excludeGst: true }), 80);
  assert.equal(rateSummary(line), 'Rate ₹100 · Net ₹84 (5+1)');
  assert.equal(costSummary(line), 'Total ₹504');
});

test('10% extra on 2 strips: net ₹90.72, and both ways of adding the % are accepted', () => {
  const line = { quantity: 2, mrp: 140, rate: 100, discountPercent: 4, schemePercent: 10, gstPercent: 5, lineAmount: 181.44 };
  assert.deepEqual([checkLine(line).status, checkLine(line).mode, netRate(line)], ['pass', 'sequential', 90.72]);
  // 20 strips: 1814.40 one after the other, 1806.00 added. Anything else fails.
  const big = (lineAmount) => checkLine({ ...line, quantity: 20, lineAmount });
  assert.equal(big(1814.4).mode, 'sequential');
  assert.equal(big(1806).mode, 'additive');
  assert.equal(big(1810).status, 'fail');
});

test('what fails, and why', () => {
  const codes = (l) => checkLine({ quantity: 2, ...DEPLATT, ...l }).reasons.map((r) => r.code);
  assert.deepEqual(codes({ rate: 112.4, mrp: 85.64 }), ['RATE_NOT_BELOW_MRP', 'AMOUNT_MISMATCH']);
  assert.deepEqual(codes({ lineAmount: 173.65 }), []); // ₹1 off is allowed
  assert.deepEqual(codes({ lineAmount: 173.67 }), ['AMOUNT_MISMATCH']);
  assert.deepEqual(codes({ lineAmount: 164.43 }), ['AMOUNT_BEFORE_GST']);
  assert.deepEqual(codes({ gstPercent: null }), ['GST_MISSING']);
  assert.deepEqual(codes({ mrp: '' }), ['MRP_MISSING']);
  assert.equal(checkLine({ quantity: 3 }).status, 'empty');
  const free = checkLine({ ...DEPLATT, quantity: 10, freeQuantity: 10, rate: 100, mrp: 130, lineAmount: 907.2 });
  assert.match(free.reasons[0].text, /10% scheme/);
});

test('Aryan bill through the vision parser: MRP 112.40, not OLD MRP 119.90, and no extra AI call', async () => {
  const openai = require('../src/utils/openaiService');
  const realFetch = global.fetch;
  const key = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test';
  const prompts = [];
  const row = (sn, name, batchNumber, quantity, p, otherMrp) => ({
    sn, name, batchNumber, expiryDate: '12/28', quantity, freeQuantity: 0, ...p, otherMrp,
    _uncertain_batchNumber: false, _uncertain_expiryDate: false, _uncertain_quantity: false, _uncertain_freeQuantity: false,
  });
  global.fetch = async (_url, opts) => {
    const text = JSON.parse(opts.body).messages[0].content[0].text;
    prompts.push(text);
    const content = prompts.length === 1
      ? { pharmacyName: 'Aryan Pharma', invoiceNumber: 'E042726-A0912300', invoiceDate: '01-01-2027', grandTotal: 351 }
      : { columns: ['MRP', 'OLD MRP', 'NPPA MRP'], items: [row(1, 'DEPLATT A 75', 'DP1', 2, DEPLATT, 119.9), row(2, 'XYLOCAINE 2%', 'XY1', 4, XYLOCAINE, null)] };
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(content) } }], usage: {} }) };
  };
  let bill;
  try {
    bill = await openai.parseImageWithOpenAIVision('x');
  } finally {
    global.fetch = realFetch;
    if (key === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = key;
  }
  assert.equal(prompts.length, 2); // header + items, as before
  assert.match(prompts[1], /OLD MRP/);
  assert.deepEqual(bill.items[0].linePrice, DEPLATT);
  assert.equal(bill.items[0].linePriceRead.quantity, 2);
  assert.equal(JSON.stringify(bill).includes('119.9'), false);
  assert.equal(bill.grandTotal, undefined); // the user types the total
  // Everything the review screen had before is unchanged
  assert.deepEqual([bill.items[1].quantity, bill.items[1].rate, bill.items[1].needsReview], [4, undefined, false]);
  for (const it of bill.items) assert.equal(checkLine({ ...it.linePrice, quantity: it.quantity }).status, 'pass');
});

test('save with total 339 works, khata gets 339, prices reach no feature', async () => {
  const bill = await save([
    scanned({ name: 'DEPLATT A 75', batchNumber: 'DP1', quantity: 2, read: DEPLATT }),
    scanned({ name: 'XYLOCAINE 2%', batchNumber: 'XY1', quantity: 4, read: XYLOCAINE }),
  ], { grandTotal: '339' });
  assert.equal(bill.grandTotal, 339);
  const ledger = await h.api('GET', `/ledger/distributor/${bill.distributorId}`);
  assert.equal(ledger.body.distributor.outstanding, 339);

  const [d] = bill.items;
  assert.deepEqual([d.linePrice.mrp, d.linePrice.rate, d.linePrice.netRate, d.linePrice.result], [112.4, 85.64, 86.33, 'pass']);
  // Measure only
  assert.deepEqual([d.mrp, d.rate, d.itemTotal], [null, 0, 0]);
  const batch = await h.prisma.productBatch.findFirst({ where: { batchNumber: 'DP1' }, include: { product: true } });
  assert.deepEqual([batch.mrp, batch.purchaseRate, batch.product.mrp, batch.product.defaultMrp], [null, null, null, null]);
  // Nothing outside the price service reads the table
  const src = path.join(__dirname, '../src');
  const users = fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.js') && fs.readFileSync(path.join(src, f), 'utf8').includes('billItemPrice'));
  assert.deepEqual(users.map((f) => path.basename(f)), ['linePriceService.js']);
});

test('5+1 puts 6 strips in stock with net rate ₹84; a later qty edit updates it', async () => {
  const read = { mrp: 140, rate: 100, discountPercent: 4, schemePercent: null, gstPercent: 5, lineAmount: 504 };
  const bill = await save([scanned({ name: 'FREEMED', batchNumber: 'FR1', quantity: 5, freeQuantity: 1, read })]);
  const stock = async () => (await h.prisma.productBatch.findFirst({ where: { batchNumber: 'FR1' } })).quantityBase;
  assert.equal(await stock(), 6);
  assert.equal(bill.items[0].linePrice.netRate, 84);

  const r = await h.api('PATCH', `/bills/items/${bill.items[0].id}`, { freeQuantity: 2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await stock(), 7);
  const price = await h.prisma.billItemPrice.findUnique({ where: { billItemId: bill.items[0].id } });
  assert.deepEqual([price.netRate, price.result], [72, 'fixed']);
});

test('same batch with another MRP: warning, not a fail', async () => {
  const q = { items: [{ name: 'deplatt a 75', batchNumber: ' dp1' }, { name: 'DEPLATT A 75', batchNumber: 'NEW' }, { name: 'OTHER', batchNumber: 'DP1' }, {}] };
  const r = await h.api('POST', `/bills/user/${USER}/previous-mrps`, q);
  assert.deepEqual(r.body.mrps, [112.4, null, null, null]);
  assert.match(mrpWarning(119.9, 112.4), /pehle ₹112.40 tha, ab ₹119.90/);
  assert.equal(mrpWarning(112.4, 112.4), null);

  const bill = await save([scanned({ name: 'DEPLATT A 75', batchNumber: 'DP1', quantity: 2, read: { ...DEPLATT, mrp: 119.9 } })]);
  assert.deepEqual([bill.items[0].linePrice.result, bill.items[0].linePrice.previousMrp], ['pass', 112.4]);

  assert.deepEqual((await h.api('POST', `/bills/user/${OTHER}/previous-mrps`, q)).body.mrps, [null, null, null, null]);
  assert.equal((await h.api('POST', `/bills/user/${USER}/previous-mrps`, q, { as: OTHER })).status, 403);
  assert.equal((await h.api('GET', `/bills/user/${USER}/price-check-report`, undefined, { as: OTHER })).status, 403);
});

test('report counts pass, fail and corrected lines of the last 14 days', async () => {
  const user = OTHER;
  const good = (n) => scanned({ name: `OK ${n}`, batchNumber: `G${n}`, quantity: 2, read: DEPLATT });
  const swapped = { ...DEPLATT, mrp: 85.64, rate: 112.4 };
  const bad = scanned({ name: 'BAD', batchNumber: 'B1', quantity: 2, read: swapped });
  const fixed = scanned({ name: 'FIXED', batchNumber: 'F1', quantity: 2, read: swapped, now: { ...DEPLATT, rate: '85.64' } });
  const unread = scanned({ name: 'UNREAD', batchNumber: 'U1', quantity: 1, read: {}, now: {} });
  const mrpFixed = scanned({ name: 'MRPFIX', batchNumber: 'M1', quantity: 2, read: { ...DEPLATT, mrp: 119.9 }, now: DEPLATT });
  const qtyFixed = scanned({ name: 'QTYFIX', batchNumber: 'Q1', quantity: 20, nowQty: 2, read: DEPLATT });
  const typed = { name: 'TYPED', batchNumber: 'T1', quantity: 2, linePrice: DEPLATT };
  const plain = { name: 'PLAIN', batchNumber: 'P1', quantity: 2 };
  const bill = await save([good(1), good(2), good(3), bad, fixed, unread, mrpFixed, qtyFixed, typed, plain], { user });
  assert.equal(bill.items.length, 10);
  assert.equal(bill.items[9].linePrice, null);

  const old = await save([good(9)], { user });
  await h.prisma.billItemPrice.updateMany({ where: { billItemId: old.items[0].id }, data: { createdAt: new Date(Date.now() - 15 * 86400000) } });
  const draft = await h.api('POST', `/bills/${user}/draft`, { parsedData: { invoiceNumber: 'D-1', items: [bad] } });
  assert.equal(draft.status, 201);

  const r = await report(user);
  assert.deepEqual([r.total, r.pass, r.fixed, r.fail, r.missedByCheck], [8, 3, 3, 2, 1]);
  assert.equal(r.summary, 'Pichle 14 din: 38% lines pass, 38% user ne theek ki.');
  assert.deepEqual(r.reasons.find((x) => x.code === 'RATE_NOT_BELOW_MRP'), { code: 'RATE_NOT_BELOW_MRP', count: 2 });

  // The draft keeps prices and free qty, and counts once it becomes a bill
  const { drafts } = (await h.api('GET', `/bills/user/${user}/drafts`)).body;
  const item = drafts[0].items[0];
  assert.equal(item.linePrice.rate, 112.4);
  const c = await h.api('POST', `/bills/${drafts[0].id}/convert`, {
    parsedData: { pharmacyName: 'Aryan Pharma', invoiceDate: TODAY, items: [{ ...item, linePriceRead: item.linePrice.readValues }] },
  }, { as: user });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.deepEqual([(await report(user)).total, (await report(user)).fail], [9, 3]);
});

test('archiving a bill keeps its prices in the archive copy', async () => {
  const bill = await save([scanned({ name: 'ARCH', batchNumber: 'AR1', quantity: 2, read: DEPLATT })]);
  assert.equal((await h.api('DELETE', `/bills/${bill.id}`)).status, 200);
  const rec = await h.prisma.archivedRecord.findFirst({ where: { entityId: bill.id } });
  assert.equal(rec.data.items[0].linePrice.mrp, 112.4);
});

test('setting "Net rate GST ke bina dikhao" is off by default and saved per shop', async () => {
  const on = await h.api('PUT', `/auth/profile/${USER}`, { netRateExcludesGst: true });
  assert.equal(on.body.user.netRateExcludesGst, true, JSON.stringify(on.body));
  assert.equal((await h.prisma.user.findUnique({ where: { id: OTHER } })).netRateExcludesGst, false);
  const again = await h.api('PUT', `/auth/profile/${USER}`, { name: 'Naya' });
  assert.equal(again.body.user.netRateExcludesGst, true);
});

// N.S Pharmaceuticals L-6318: AMOUNT is rate x qty; 4.70% CD and 5% GST are at the bottom.
const nsBill = (gstPercent = 5) => [
  { quantity: 10, freeQuantity: 0, mrp: 258.8, rate: 85, lineAmount: 850 },
  { quantity: 3, freeQuantity: 0, mrp: 117.15, rate: 33, lineAmount: 99 },
  { quantity: 10, freeQuantity: 2, mrp: 274.51, rate: 48, lineAmount: 480 },
].map((l) => ({ ...l, discountPercent: 4.7, schemePercent: 0, gstPercent }));

test('bill whose line amount is before discount and GST: lines pass, net rate and total are after both', () => {
  const lines = withAmountBasis(nsBill());
  assert.deepEqual(lines.map((l) => [l.amountBasis, checkLine(l).status]), Array(3).fill(['gross', 'pass']));
  assert.equal(rateSummary(lines[2]), 'Rate ₹48 · Net ₹40.03 (10+2)');
  assert.equal(costSummary(lines[2]), 'Total ₹480.31'); // not the printed 480
  assert.equal(netRate(lines[2], { excludeGst: true }), 38.12);
  assert.equal(checkBillTotal(lines, '1430').state, 'match');
  assert.match(checkBillTotal(lines, '1418').text, /^₹11.92 ka farak hai.*pehle ka hai/);

  // 18% GST: discount and GST no longer cancel out
  const other = withAmountBasis(nsBill(18));
  assert.deepEqual(other.map((l) => checkLine(l).status), ['pass', 'pass', 'pass']);
  assert.equal(netRate(other[2]), 44.98);
  assert.equal(checkBillTotal(other, '1607').state, 'match');
});

test('amount before GST only; and one odd line never changes the whole bill', () => {
  const beforeGst = withAmountBasis(nsBill(12).map((l) => ({ ...l, lineAmount: l.lineAmount * 0.953 })));
  assert.deepEqual(beforeGst.map((l) => [l.amountBasis, checkLine(l).status]), Array(3).fill(['beforeGst', 'pass']));
  assert.equal(netRate(beforeGst[2]), 42.69);

  const aryan = [{ ...DEPLATT, quantity: 2 }, { ...XYLOCAINE, quantity: 4 }];
  assert.equal(withAmountBasis(aryan)[0].amountBasis, 'final');
  const odd = withAmountBasis([...aryan, { ...DEPLATT, quantity: 20, lineAmount: 1712.8 }]);
  assert.deepEqual(odd.map((l) => checkLine(l).status), ['pass', 'pass', 'fail']);
});

test('the same bill saved: 12 strips in stock, net rate after discount and GST, still right after a qty edit', async () => {
  const bill = await save(nsBill().map(({ quantity, freeQuantity, ...read }, i) =>
    scanned({ name: `NS ITEM ${i}`, batchNumber: `NS${i}`, quantity, freeQuantity, read })), { invoiceNumber: 'L-6318', grandTotal: 1430 });
  assert.deepEqual(bill.items.map((i) => [i.linePrice.amountBasis, i.linePrice.result]), Array(3).fill(['gross', 'pass']));
  assert.equal(bill.items[2].quantity + bill.items[2].freeQuantity, 12);
  assert.equal(bill.items[2].linePrice.netRate, 40.03);
  assert.equal(bill.grandTotal, 1430);
  const { recheckSavedLine } = require('../src/services/linePriceService');
  await recheckSavedLine(h.prisma, { ...bill.items[2], freeQuantity: 0 });
  const row = await h.prisma.billItemPrice.findUnique({ where: { billItemId: bill.items[2].id } });
  assert.deepEqual([row.netRate, row.amountBasis, row.status], [48.03, 'gross', 'pass']);
});

test('Aryan bill E042726-A1384883: 9 lines pass, 2% in Sch%/free is a discount, total 2304 matches', () => {
  // qty, mrp, trade price, dis %, sch %, net amt
  const lines = withAmountBasis([
    [1, 137.03, 104.4, 4, 0, 105.23], [1, 898, 684.19, 4, 0, 689.66], [1, 72.98, 55.6, 4, 0, 56.05],
    [1, 241.5, 184, 4, 0, 185.47], [1, 87.88, 66.96, 4, 2, 66.15], [1, 199, 151.62, 6, 0, 149.65],
    [2, 123.6, 94.17, 4, 0, 189.85], [2, 260.5, 198.48, 4, 0, 400.13], [1, 601.45, 458.25, 4, 0, 461.92],
  ].map(([quantity, mrp, rate, discountPercent, schemePercent, lineAmount]) => (
    { quantity, mrp, rate, discountPercent, schemePercent, gstPercent: 5, lineAmount })));
  assert.equal(lines[0].amountBasis, 'final');
  for (const line of lines) {
    const check = checkLine(line);
    assert.equal(check.status, 'pass');
    assert.ok(Math.abs(check.expected - line.lineAmount) <= 0.02, `${check.expected} vs ${line.lineAmount}`);
  }
  assert.equal(checkLine(lines[4]).mode, 'sequential'); // 66.15, not 66.09
  assert.equal(checkBillTotal(lines, '2304').state, 'match');
});
