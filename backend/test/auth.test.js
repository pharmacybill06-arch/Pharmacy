/**
 * Auth: OTP login issues a JWT, every route takes the shop from the token, another
 * shop's data is 403 (wrong :userId) or 404 (someone else's record), files are private,
 * CORS is restricted, devOtp never leaks in production, OTP sends are rate-limited.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const h = require('./helpers');
const rateLimit = require('../src/middleware/rateLimit');
const { signToken } = require('../src/middleware/auth');

const A = 'user_auth_a';
const B = 'user_auth_b';
let bBill;
let bItem;
let bPayment;
let bProduct;
let bDistributor;
const UPLOAD = path.join(__dirname, '../uploads/payments', `111-${B}-receipt.jpg`);

function withEnv(vars, fn) {
  const old = {};
  for (const k of Object.keys(vars)) {
    old[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  return Promise.resolve(fn()).finally(() => {
    for (const k of Object.keys(old)) {
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    }
  });
}

test.before(async () => {
  await h.startServer();
  await h.resetDb();
  await h.createUser(A);
  await h.createUser(B);
  const r = await h.saveBill(B, {
    distributor: 'B Pharma',
    invoiceNumber: 'B-1',
    invoiceDate: '01-11-2026',
    grandTotal: 500,
    items: [{ name: 'B Med', batchNumber: 'BB1', expiryDate: '12/27', quantity: 5, humanVerified: true }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  bBill = await h.prisma.bill.findFirst({ where: { userId: B }, include: { items: true } });
  bItem = bBill.items[0];
  bDistributor = await h.prisma.distributor.findFirst({ where: { userId: B } });
  bProduct = await h.prisma.product.findFirst({ where: { userId: B } });
  bPayment = await h.prisma.payment.create({
    data: { userId: B, distributorId: bDistributor.id, amount: 100, paymentDate: new Date('2026-11-05') },
  });
  fs.mkdirSync(path.dirname(UPLOAD), { recursive: true });
  fs.writeFileSync(UPLOAD, 'jpg');
});

test.after(async () => {
  fs.rmSync(UPLOAD, { force: true });
  await h.stopServer();
});

test('OTP login returns a token that works; profile comes from the token', async () => {
  rateLimit.reset();
  const phone = '9876500001';
  const sent = await h.api('POST', '/auth/send-otp', { phone }, { as: null });
  assert.equal(sent.status, 200);
  assert.match(sent.body.devOtp, /^\d{6}$/, 'devOtp only outside production');
  const bad = await h.api('POST', '/auth/verify-otp', { phone, otp: '000000' }, { as: null });
  assert.equal(bad.status, 400);
  const ok = await h.api('POST', '/auth/verify-otp', { phone, otp: sent.body.devOtp, name: 'N', shopName: 'S' }, { as: null });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
  const me = await h.api('GET', '/auth/me', undefined, { token: ok.body.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, ok.body.user.id);
  assert.equal(me.body.user.phone, phone);
  // old URL shape, someone else's id -> 403
  assert.equal((await h.api('GET', `/auth/profile/${A}`, undefined, { token: ok.body.token })).status, 403);
});

test('production: no devOtp; no SMS provider -> 503 instead of a silent fake send', async () => {
  rateLimit.reset();
  await withEnv({ NODE_ENV: 'production', JWT_SECRET: 'prod-test-'.repeat(5), SMS_PROVIDER: undefined, ALLOW_DEV_OTP: undefined }, async () => {
    const r = await h.api('POST', '/auth/send-otp', { phone: '9876500002' }, { as: null });
    assert.equal(r.status, 503);
    assert.equal(r.body.devOtp, undefined);
  });
  rateLimit.reset();
  await withEnv({ NODE_ENV: 'production', JWT_SECRET: 'prod-test-'.repeat(5), SMS_PROVIDER: 'console' }, async () => {
    const r = await h.api('POST', '/auth/send-otp', { phone: '9876500003' }, { as: null });
    assert.equal(r.status, 503, 'console provider is refused in production');
  });
});

test('OTP send is rate-limited per phone', async () => {
  rateLimit.reset();
  const phone = '9876500004';
  assert.equal((await h.api('POST', '/auth/send-otp', { phone }, { as: null })).status, 200);
  assert.equal((await h.api('POST', '/auth/send-otp', { phone }, { as: null })).status, 429, '30s gap');
});

test('no token / bad token / expired-by-logout token -> 401', async () => {
  assert.equal((await h.api('GET', `/bills/user/${B}`, undefined, { as: null })).status, 401);
  assert.equal((await h.api('GET', `/bills/user/${B}`, undefined, { token: 'garbage' })).status, 401);
  const forged = require('jsonwebtoken').sign({ sub: B, v: 0 }, 'wrong-secret');
  assert.equal((await h.api('GET', `/bills/user/${B}`, undefined, { token: forged })).status, 401);
  assert.equal((await h.api('GET', `/products/${B}`, undefined, { as: null })).status, 401);
  assert.equal((await h.api('POST', '/ai/parse-ocr', { ocrText: 'x' }, { as: null })).status, 401, 'AI costs money');
});

test("A's token on B's :userId -> 403, B's data untouched", async () => {
  for (const [m, p, body] of [
    ['GET', `/bills/user/${B}`],
    ['GET', `/products/${B}`],
    ['GET', `/distributors/user/${B}`],
    ['GET', `/ledger/user/${B}/summary`],
    ['GET', `/expiry/user/${B}/window`],
    ['GET', `/sales/user/${B}`],
    ['GET', `/patients/${B}`],
    ['GET', `/purchase-returns/user/${B}`],
    ['GET', `/reports/user/${B}/monthly`],
    ['POST', `/bills/${B}/save`, { parsedData: { items: [] } }],
    ['DELETE', `/users/${B}`],
    ['PUT', `/users/${B}/push-token`, { token: 'x' }],
  ]) {
    const r = await h.api(m, p, body, { as: A });
    assert.equal(r.status, 403, `${m} ${p}`);
  }
  assert.ok(await h.prisma.user.findUnique({ where: { id: B } }));
});

test("A's token on B's record ids -> 404 (incl. the old unchecked expiry item + ledger payment routes)", async () => {
  for (const [m, p, body] of [
    ['GET', `/bills/${bBill.id}`],
    ['PUT', `/bills/${bBill.id}`, { notes: 'hack' }],
    ['DELETE', `/bills/${bBill.id}`],
    ['PATCH', `/bills/items/${bItem.id}`, { quantity: 1 }],
    ['PATCH', `/expiry/items/${bItem.id}/action`, { action: 'update_qty', remainingQty: 0 }],
    ['PUT', `/ledger/payments/${bPayment.id}`, { amount: 1 }],
    ['POST', `/ledger/payments/${bPayment.id}/archive`],
    ['GET', `/ledger/distributor/${bDistributor.id}`],
    ['DELETE', `/distributors/${bDistributor.id}`],
    ['GET', `/payments/${bPayment.id}`],
    ['GET', `/products/${A}/${bProduct.id}`],
    ['GET', `/sales/preview-allocation?productId=${bProduct.id}&quantityBase=1`],
  ]) {
    const r = await h.api(m, p, body, { as: A });
    assert.equal(r.status, 404, `${m} ${p} -> ${r.status}`);
  }
  const bill = await h.prisma.bill.findUnique({ where: { id: bBill.id }, include: { items: true } });
  assert.ok(bill, 'bill not deleted');
  assert.equal(bill.items[0].quantity, bItem.quantity, 'item not changed');
  const pay = await h.prisma.payment.findUnique({ where: { id: bPayment.id } });
  assert.equal(pay.amount, 100);
  assert.equal(pay.isArchived, false);
});

test('userId in query/body cannot point at another shop', async () => {
  assert.equal((await h.api('GET', `/email-bills/logs?userId=${B}`, undefined, { as: A })).status, 403);
  assert.equal((await h.api('POST', '/email-bills/check-duplicate', { userId: B, invoiceNumber: 'B-1' }, { as: A })).status, 403);
  // no userId sent -> pinned to the caller
  const own = await h.api('GET', '/email-bills/logs', undefined, { as: A });
  assert.equal(own.status, 200);
});

test('own data still works with the token', async () => {
  const r = await h.api('GET', `/bills/${bBill.id}`, undefined, { as: B });
  assert.equal(r.status, 200);
  assert.equal((await h.api('GET', `/bills/user/${B}`, undefined, { as: B })).status, 200);
});

test('user list and unauthenticated user creation are gone', async () => {
  assert.equal((await h.api('GET', '/users', undefined, { as: A })).status, 404);
  assert.equal((await h.api('POST', '/users', { phone: '9000000000' }, { as: A })).status, 404);
  assert.equal((await h.api('POST', '/users', { phone: '9000000000' }, { as: null })).status, 401);
});

test('uploads: login required and only the owner gets the file', async () => {
  const origin = h.baseUrlOf().replace(/\/api$/, '');
  const url = `${origin}/uploads/payments/111-${B}-receipt.jpg`;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${h.tokenOf(A)}` } })).status, 404);
  assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${h.tokenOf(B)}` } })).status, 200);
  assert.equal((await fetch(`${url}?token=${h.tokenOf(B)}`)).status, 200, '<img src> form');
  assert.equal((await fetch(`${origin}/uploads/payments/..%2F..%2Fpackage.json?token=${h.tokenOf(B)}`)).status, 404);
});

test('logout-all kills existing tokens', async () => {
  const user = await h.createUser('user_auth_c');
  const token = signToken(user);
  assert.equal((await h.api('GET', '/auth/me', undefined, { token })).status, 200);
  assert.equal((await h.api('POST', '/auth/logout-all', undefined, { token })).status, 200);
  assert.equal((await h.api('GET', '/auth/me', undefined, { token })).status, 401);
});

test('cron endpoints use x-cron-secret, not a user token', async () => {
  await withEnv({ CRON_SECRET: 's3cret' }, async () => {
    assert.equal((await h.api('POST', '/reports/run-due', {}, { as: null })).status, 401);
    assert.equal((await h.api('POST', '/reports/run-due', {}, { as: null, headers: { 'x-cron-secret': 's3cret' } })).status, 200);
    assert.equal((await h.api('POST', '/patients/low-stock-alerts/run', {}, { as: A })).status, 401, 'user token is not enough');
  });
});

test('CORS: unknown browser origins get no CORS headers; native apps (no Origin) unaffected', async () => {
  await withEnv({ CORS_ORIGINS: 'https://app.setu.example' }, async () => {
    const base = h.baseUrlOf();
    const evil = await fetch(`${base}/health`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(evil.headers.get('access-control-allow-origin'), null);
    const good = await fetch(`${base}/health`, { headers: { Origin: 'https://app.setu.example' } });
    assert.equal(good.headers.get('access-control-allow-origin'), 'https://app.setu.example');
    assert.equal((await fetch(`${base}/health`)).status, 200);
  });
});

test('AUTH_MODE=transition lets old token-less builds through, but never a bad token', async () => {
  await withEnv({ AUTH_MODE: 'transition' }, async () => {
    assert.equal((await h.api('GET', `/bills/user/${B}`, undefined, { as: null })).status, 200);
    assert.equal((await h.api('GET', `/bills/user/${B}`, undefined, { token: 'garbage' })).status, 401);
    assert.equal((await h.api('GET', `/bills/user/${B}`, undefined, { as: A })).status, 403);
  });
});
