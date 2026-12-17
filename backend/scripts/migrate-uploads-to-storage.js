#!/usr/bin/env node
/**
 * One-time: copy bill photos and payment proofs from the server's local disk
 * (backend/uploads/bills, backend/uploads/payments) into the object-storage bucket.
 *
 * Run it ONCE on the Render server (Shell tab), after STORAGE_* env vars are set:
 *     node scripts/migrate-uploads-to-storage.js            # copy
 *     node scripts/migrate-uploads-to-storage.js --dry-run  # only list what it would copy
 *
 * Safe to run again: files already in the bucket are skipped. Local files are NOT
 * removed. DB rows don't change: paths stay /uploads/<folder>/<name>, and the
 * /uploads route reads them from the bucket from now on.
 *
 * At the end it also lists DB rows (Bill.filePath, Payment.screenshotPath) whose file is
 * neither in the bucket nor on disk — those were already lost to an earlier deploy.
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const storage = require('../src/services/storageService');

const DRY = process.argv.includes('--dry-run');
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.pdf': 'application/pdf' };

async function main() {
  if (!storage.isRemote()) {
    console.error('STORAGE_BUCKET (and STORAGE_ENDPOINT / keys) not set — nothing to migrate to.');
    process.exit(1);
  }
  const totals = { copied: 0, skipped: 0, failed: 0 };
  for (const folder of storage.FOLDERS) {
    const dir = path.join(storage.LOCAL_ROOT, folder);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (!fs.statSync(full).isFile()) continue;
      const key = `${folder}/${name}`;
      try {
        if (await storage.existsRemote(key)) { totals.skipped++; continue; }
        if (DRY) { console.log('would copy', key); totals.copied++; continue; }
        const type = MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
        await storage.put(key, fs.readFileSync(full), type);
        totals.copied++;
        console.log('copied', key);
      } catch (err) {
        totals.failed++;
        console.error('FAILED', key, err.message);
      }
    }
  }
  console.log(`\nDone${DRY ? ' (dry run)' : ''}: ${totals.copied} copied, ${totals.skipped} already there, ${totals.failed} failed.`);

  // Which DB rows point at files that exist nowhere?
  if (process.env.DATABASE_URL) {
    const prisma = require('../src/models/prisma');
    const bills = await prisma.bill.findMany({ where: { filePath: { startsWith: '/uploads/' } }, select: { id: true, userId: true, filePath: true } });
    const pays = await prisma.payment.findMany({ where: { screenshotPath: { startsWith: '/uploads/' } }, select: { id: true, userId: true, screenshotPath: true } });
    const missing = [];
    for (const r of [...bills.map((b) => ({ ...b, p: b.filePath, kind: 'bill' })), ...pays.map((p) => ({ ...p, p: p.screenshotPath, kind: 'payment' }))]) {
      const key = storage.keyFromPath(r.p);
      if (!key) continue;
      const found = await storage.get(key).catch(() => null);
      if (found) { if (found.stream?.destroy) found.stream.destroy(); continue; }
      missing.push(`${r.kind} ${r.id} -> ${r.p}`);
    }
    console.log(`\nDB rows checked: ${bills.length + pays.length}. Files missing everywhere: ${missing.length}`);
    missing.forEach((m) => console.log('  MISSING', m));
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
