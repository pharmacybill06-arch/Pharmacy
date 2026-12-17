/**
 * Archive, never delete + permanent file storage.
 *  - Every DELETE route archives: rows (or a full JSON copy in ArchivedRecord) stay.
 *  - No business table is hard-deleted anywhere in src/ (static guard).
 *  - Bill photos / payment proofs go through storageService (bucket when configured,
 *    disk fallback for files not yet migrated) and keep the owner check.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const h = require('./helpers');
const storage = require('../src/services/storageService');

const USER = 'user_archive';
const OTHER = 'user_other_shop';

test.before(async () => {
  await h.startServer();
  await h.resetDb();
  await h.createUser(USER);
  await h.createUser(OTHER);
  h.clock.setNow(h.istInstant('2026-12-17T11:00:00'));
});
test.after(async () => {
  delete process.env.STORAGE_BUCKET;
  storage._setClient(null);
  await h.stopServer();
});

const ITEM = { name: 'Dolo 650', batchNumber: 'D1', expiryDate: '12/28', quantity: 10, rate: 20, mrp: 30, amount: 200 };

test('DELETE bill archives: full copy in ArchivedRecord, gone from ledger, photo kept', async () => {
  const r = await h.saveBill(USER, { distributor: 'Arch Pharma', invoiceNumber: 'AR-1', invoiceDate: '10-12-2026', grandTotal: 500, items: [ITEM] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const billId = r.body.bill?.id || r.body.billId || (await h.prisma.bill.findFirst({ where: { invoiceNumber: 'AR-1' } })).id;
  await h.prisma.bill.update({ where: { id: billId }, data: { filePath: `/uploads/bills/1-${USER}-keep.jpg` } });

  const del = await h.api('DELETE', `/bills/${billId}`);
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.equal(del.body.archived, true);

  assert.equal(await h.prisma.bill.findUnique({ where: { id: billId } }), null, 'out of the live books');
  const arch = await h.prisma.archivedRecord.findFirst({ where: { entityId: billId } });
  assert.ok(arch, 'archived copy exists');
  assert.equal(arch.userId, USER);
  assert.equal(arch.entityType, 'bill');
  assert.equal(arch.data.invoiceNumber, 'AR-1');
  assert.equal(arch.data.grandTotal, 500);
  assert.equal(arch.data.items.length, 1);
  assert.equal(arch.data.filePath, `/uploads/bills/1-${USER}-keep.jpg`);
});

test('DELETE bill item archives the line', async () => {
  const r = await h.saveBill(USER, { distributor: 'Arch Pharma', invoiceNumber: 'AR-2', invoiceDate: '11-12-2026', grandTotal: 400, items: [ITEM, { ...ITEM, name: 'Crocin', batchNumber: 'C1' }] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const bill = await h.prisma.bill.findFirst({ where: { invoiceNumber: 'AR-2' }, include: { items: true } });
  const item = bill.items.find((i) => i.name === 'Crocin');
  const del = await h.api('DELETE', `/bills/items/${item.id}`);
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.equal(await h.prisma.billItem.findUnique({ where: { id: item.id } }), null);
  const arch = await h.prisma.archivedRecord.findFirst({ where: { entityId: item.id } });
  assert.equal(arch.entityType, 'bill_item');
  assert.equal(arch.data.name, 'Crocin');
  assert.equal(arch.data.billId, bill.id);
});

test('another shop cannot archive my bill', async () => {
  const bill = await h.prisma.bill.findFirst({ where: { invoiceNumber: 'AR-2' } });
  const r = await h.api('DELETE', `/bills/${bill.id}`, undefined, { as: OTHER });
  assert.equal(r.status, 404);
  assert.ok(await h.prisma.bill.findUnique({ where: { id: bill.id } }));
});

test('DELETE product ?permanent=true no longer hard-deletes', async () => {
  const p = await h.prisma.product.create({ data: { userId: USER, name: 'Zinc', nameNormalized: 'zinc' } });
  const r = await h.api('DELETE', `/products/${USER}/${p.id}?permanent=true`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = await h.prisma.product.findUnique({ where: { id: p.id } });
  assert.ok(row, 'row kept');
  assert.equal(row.isActive, false);
});

test('DELETE /payments/:id archives the payment', async () => {
  const p = await h.prisma.payment.create({
    data: { userId: USER, amount: 100, paymentDate: new Date('2026-12-15T06:00:00Z'), payeeName: 'X', paymentStatus: 'completed' },
  });
  const r = await h.api('DELETE', `/payments/${p.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = await h.prisma.payment.findUnique({ where: { id: p.id } });
  assert.ok(row);
  assert.equal(row.isArchived, true);
});

test('DELETE /users/:id archives: data kept, token dead, login refused', async () => {
  const u = await h.createUser('user_leaving', { phone: '9876511111' });
  await h.prisma.product.create({ data: { userId: u.id, name: 'Kept', nameNormalized: 'kept' } });

  const r = await h.api('DELETE', `/users/${u.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = await h.prisma.user.findUnique({ where: { id: u.id } });
  assert.ok(row, 'user row kept');
  assert.equal(row.isArchived, true);
  assert.equal(await h.prisma.product.count({ where: { userId: u.id } }), 1, 'shop data kept');

  const again = await h.api('GET', `/users/${u.id}`, undefined, { token: h.tokenOf(u.id) });
  assert.equal(again.status, 401);

  const sent = await h.api('POST', '/auth/send-otp', { phone: '9876511111' }, { as: null });
  const login = await h.api('POST', '/auth/verify-otp', { phone: '9876511111', otp: sent.body.devOtp }, { as: null });
  assert.equal(login.status, 403);
  assert.equal(login.body.code, 'ACCOUNT_ARCHIVED');
});

test('static guard: nothing in src/ hard-deletes business data', () => {
  // Allowed: archive service (copies first), throwaway/derived tables, in-memory Maps.
  const ALLOWED_MODELS = new Set(['otp', 'paymentAllocation', 'billDetectionCache', 'emailProcessingLog']);
  const ALLOWED_FILES = new Set(['services/archiveService.js']);
  const offenders = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f);
      if (fs.statSync(full).isDirectory()) { walk(full); continue; }
      if (!f.endsWith('.js')) continue;
      const rel = path.relative(path.join(__dirname, '../src'), full).split(path.sep).join('/');
      const src = fs.readFileSync(full, 'utf8');
      for (const m of src.matchAll(/\b(?:prisma|tx)\.(\w+)\.(delete|deleteMany)\(/g)) {
        if (ALLOWED_FILES.has(rel) || ALLOWED_MODELS.has(m[1])) continue;
        // convertDraft replaces a draft's own line items with the edited ones
        if (rel === 'controllers/billController.js' && m[1] === 'billItem' && m[2] === 'deleteMany') continue;
        offenders.push(`${rel}: ${m[0]}`);
      }
      if (/router\.delete\(/.test(src) && /prisma\.\$executeRaw(Unsafe)?\(`\s*DELETE/i.test(src)) offenders.push(`${rel}: raw DELETE`);
    }
  };
  walk(path.join(__dirname, '../src'));
  assert.deepEqual(offenders, []);
});

// ─── Storage ────────────────────────────────────────────────────────────────

function fakeBucket() {
  const objects = new Map();
  const client = {
    objects,
    async send(cmd) {
      const name = cmd.constructor.name;
      const { Key, Body, ContentType } = cmd.input;
      if (name === 'PutObjectCommand') { objects.set(Key, { Body: Buffer.from(Body), ContentType }); return {}; }
      const o = objects.get(Key);
      if (!o) { const e = new Error('nf'); e.name = name === 'HeadObjectCommand' ? 'NotFound' : 'NoSuchKey'; e.$metadata = { httpStatusCode: 404 }; throw e; }
      if (name === 'HeadObjectCommand') return {};
      const { Readable } = require('stream');
      return { Body: Readable.from(o.Body), ContentType: o.ContentType, ContentLength: o.Body.length };
    },
  };
  return client;
}

async function uploadAttachment(userId, bytes, name = 'upi.png') {
  const form = new FormData();
  form.append('attachment', new Blob([bytes], { type: 'image/png' }), name);
  const res = await fetch(`${h.baseUrlOf()}/ledger/user/${userId}/upload-attachment`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${h.tokenOf(userId)}` },
    body: form,
  });
  return { status: res.status, body: await res.json() };
}

test('payment proof goes to the bucket (not disk) and is served back to its owner only', async () => {
  const bucket = fakeBucket();
  process.env.STORAGE_BUCKET = 'setu-files';
  storage._setClient(bucket);
  try {
    const bytes = Buffer.from('fake-png-bytes');
    const up = await uploadAttachment(USER, bytes, 'my upi (1).png');
    assert.equal(up.status, 201, JSON.stringify(up.body));
    assert.match(up.body.attachmentPath, new RegExp(`^/uploads/payments/\\d+-${USER}-my_upi__1_.png$`));
    const key = storage.keyFromPath(up.body.attachmentPath);
    assert.ok(bucket.objects.has(key), 'stored in bucket');
    assert.equal(fs.existsSync(path.join(storage.LOCAL_ROOT, key)), false, 'not on local disk');

    const base = h.baseUrlOf().replace(/\/api$/, '');
    const mine = await fetch(`${base}${up.body.attachmentPath}?token=${h.tokenOf(USER)}`);
    assert.equal(mine.status, 200);
    assert.equal(Buffer.from(await mine.arrayBuffer()).toString(), 'fake-png-bytes');

    const theirs = await fetch(`${base}${up.body.attachmentPath}?token=${h.tokenOf(OTHER)}`);
    assert.equal(theirs.status, 404);
  } finally {
    delete process.env.STORAGE_BUCKET;
    storage._setClient(null);
  }
});

test('old file still only on disk is served until migrated; migration copies it', async () => {
  const name = `${Date.now()}-${USER}-old.jpg`;
  const local = path.join(storage.LOCAL_ROOT, 'bills', name);
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.writeFileSync(local, 'old-bytes');
  const bucket = fakeBucket();
  process.env.STORAGE_BUCKET = 'setu-files';
  storage._setClient(bucket);
  try {
    const base = h.baseUrlOf().replace(/\/api$/, '');
    const r = await fetch(`${base}/uploads/bills/${name}?token=${h.tokenOf(USER)}`);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'old-bytes');

    // What the migration script does per file
    assert.equal(await storage.existsRemote(`bills/${name}`), false);
    await storage.put(`bills/${name}`, fs.readFileSync(local), 'image/jpeg');
    assert.equal(await storage.existsRemote(`bills/${name}`), true);
  } finally {
    delete process.env.STORAGE_BUCKET;
    storage._setClient(null);
    fs.unlinkSync(local);
  }
});

test('without a bucket (dev) files go to local disk', async () => {
  const p = await storage.saveBuffer('bills', USER, Buffer.from('x'), { name: 'a.jpg' });
  const key = storage.keyFromPath(p);
  const full = path.join(storage.LOCAL_ROOT, key);
  assert.ok(fs.existsSync(full));
  fs.unlinkSync(full);
  assert.equal(storage.keyFromPath('/uploads/../etc/passwd'), null);
  await assert.rejects(storage.put('../x', Buffer.from('')), /Invalid/);
  await assert.rejects(storage.put('secrets/x', Buffer.from('')), /Invalid/);
});
