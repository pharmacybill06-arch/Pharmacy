/**
 * File storage for bill photos and payment proofs.
 *
 * Render's disk is wiped on every deploy, so files must live in object storage.
 * Driver is chosen from env:
 *   - STORAGE_BUCKET set  -> S3-compatible bucket (Cloudflare R2 recommended; AWS S3 and
 *                            Supabase Storage's S3 endpoint work the same way).
 *        STORAGE_ENDPOINT          e.g. https://<account-id>.r2.cloudflarestorage.com
 *        STORAGE_ACCESS_KEY_ID
 *        STORAGE_SECRET_ACCESS_KEY
 *        STORAGE_REGION            'auto' for R2 (default)
 *   - otherwise           -> local disk under backend/uploads (dev, tests).
 *
 * Every stored file keeps the same public path shape as before: /uploads/<folder>/<name>,
 * where name is `<ts>-<userId>-<original>`. GET /uploads/:folder/:file (app.js) checks
 * the owner from that name and streams the file from here, so clients and DB rows do
 * not change, and files that are still only on the old disk keep working until migrated.
 */
const fs = require('fs');
const path = require('path');

const LOCAL_ROOT = path.join(__dirname, '../../uploads');
const FOLDERS = ['bills', 'payments', 'logos'];

let s3 = null; // lazily created S3 client (tests may inject one with _setClient)

function bucket() {
  return process.env.STORAGE_BUCKET || '';
}

function isRemote() {
  return Boolean(bucket());
}

function client() {
  if (s3) return s3;
  const { S3Client } = require('@aws-sdk/client-s3');
  s3 = new S3Client({
    region: process.env.STORAGE_REGION || 'auto',
    endpoint: process.env.STORAGE_ENDPOINT || undefined,
    forcePathStyle: Boolean(process.env.STORAGE_ENDPOINT),
    credentials: {
      accessKeyId: process.env.STORAGE_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY || '',
    },
  });
  return s3;
}

function assertKey(key) {
  const [folder, name, ...rest] = String(key).split('/');
  if (!FOLDERS.includes(folder) || !name || rest.length || name.includes('..')) {
    throw new Error(`Invalid storage key: ${key}`);
  }
}

function safeName(name) {
  const base = path.basename(String(name || 'file')).replace(/[^A-Za-z0-9._]/g, '_');
  return base.slice(-80) || 'file';
}

/** '/uploads/bills/x.jpg' -> 'bills/x.jpg' (null if not an uploads path). */
function keyFromPath(p) {
  const m = /^\/?uploads\/([^/]+\/[^/]+)$/.exec(String(p || ''));
  return m ? m[1] : null;
}

/** Store bytes under key ('<folder>/<name>'). Returns the /uploads/... path to save in DB. */
async function put(key, buffer, contentType = 'application/octet-stream') {
  assertKey(key);
  if (isRemote()) {
    const { PutObjectCommand } = require('@aws-sdk/client-s3');
    await client().send(new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      Body: buffer,
      ContentType: contentType,
    }));
  } else {
    const full = path.join(LOCAL_ROOT, key);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, buffer);
  }
  return `/uploads/${key}`;
}

/**
 * Save a multer file (memoryStorage: buffer, originalname, mimetype) for a shop.
 * Name is `<ts>-<userId>-<original>` so the /uploads route can check the owner.
 */
async function saveUpload(folder, userId, file) {
  if (!file || !file.buffer) throw new Error('No file to save');
  const key = `${folder}/${Date.now()}-${userId || 'anonymous'}-${safeName(file.originalname)}`;
  return put(key, file.buffer, file.mimetype);
}

/** Same as saveUpload but from raw bytes (e.g. a base64 image in a JSON body). */
async function saveBuffer(folder, userId, buffer, { name = 'photo.jpg', contentType = 'image/jpeg' } = {}) {
  return saveUpload(folder, userId, { buffer, originalname: name, mimetype: contentType });
}

/**
 * Read a stored file. Looks in the bucket first (when configured), then on local disk
 * (files written before the move, not yet migrated). Returns null when it's nowhere.
 * -> { stream, contentType, contentLength }
 */
async function get(key) {
  assertKey(key);
  if (isRemote()) {
    const { GetObjectCommand } = require('@aws-sdk/client-s3');
    try {
      const out = await client().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
      return { stream: out.Body, contentType: out.ContentType, contentLength: out.ContentLength };
    } catch (err) {
      const status = err?.$metadata?.httpStatusCode;
      if (!(err?.name === 'NoSuchKey' || err?.name === 'NotFound' || status === 404)) throw err;
    }
  }
  const full = path.join(LOCAL_ROOT, key);
  if (!fs.existsSync(full)) return null;
  return { stream: fs.createReadStream(full), contentType: undefined, contentLength: fs.statSync(full).size, localPath: full };
}

/** Does the bucket already have this key? (used by the migration script) */
async function existsRemote(key) {
  const { HeadObjectCommand } = require('@aws-sdk/client-s3');
  try {
    await client().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
    return true;
  } catch (err) {
    if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NotFound') return false;
    throw err;
  }
}

function _setClient(c) {
  s3 = c;
}

module.exports = {
  FOLDERS,
  LOCAL_ROOT,
  isRemote,
  put,
  saveUpload,
  saveBuffer,
  get,
  existsRemote,
  keyFromPath,
  safeName,
  _setClient,
};
