/**
 * Auth: phone-OTP login issues a JWT; every protected request derives the shop (userId)
 * from that token, never from what the client says.
 *
 *   - requireAuth            verifies `Authorization: Bearer <jwt>` (or ?token= for file
 *                            URLs), loads the user, sets req.user / req.userId.
 *   - scopeRequest           forces req.query.userId / req.body.userId to the token's user
 *                            (403 if the client sent a different one) and checks any
 *                            top-level resource ids in query/body belong to the user.
 *   - protectRouter(router)  registers router.param handlers so a :userId that is not the
 *                            caller's is 403, and a :billId/:productId/... that belongs to
 *                            another shop is 404 (same answer as "doesn't exist").
 *
 * AUTH_MODE=transition lets requests WITHOUT a token through (old app builds that only
 * know the userId) while still rejecting bad/mismatched tokens. Use it only while old
 * builds are being replaced; the default is enforce.
 */
const jwt = require('jsonwebtoken');
const prisma = require('../models/prisma');

const DEFAULT_TTL = '180d';
// JWT_TTL needs a unit ("180d"). jsonwebtoken reads a bare "180" as 180 MILLISECONDS, which
// would log every shop out at once, so anything without a unit falls back to the default.
function resolveTtl(raw = process.env.JWT_TTL) {
  const value = String(raw || '').trim();
  if (!value) return DEFAULT_TTL;
  if (/^[1-9]\d*\s?(s|m|h|d|w|y)$/i.test(value)) return value;
  console.warn(`[Auth] JWT_TTL "${value}" is not valid (use e.g. 180d). Using ${DEFAULT_TTL}.`);
  return DEFAULT_TTL;
}
const TOKEN_TTL = resolveTtl();

// A shop that keeps using the app never has to log in again: once its token is this old,
// app start (GET /auth/me) hands out a fresh one.
const RENEW_AFTER_SECONDS = 30 * 24 * 60 * 60;
const DEV_SECRET = 'setu-dev-only-secret-do-not-use-in-production';

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function getSecret() {
  const secret = process.env.JWT_SECRET;
  const placeholder = !secret || /your_64_char|change_?me|^x+$/i.test(secret);
  if (secret && secret.length >= 32 && !(placeholder && isProduction())) return secret;
  if (isProduction()) {
    throw new Error('JWT_SECRET must be a real random value (32+ chars) in production');
  }
  return secret || DEV_SECRET;
}

function authMode() {
  return (process.env.AUTH_MODE || 'enforce').toLowerCase() === 'transition' ? 'transition' : 'enforce';
}

function signToken(user) {
  return jwt.sign({ sub: user.id, v: user.tokenVersion || 0 }, getSecret(), {
    expiresIn: TOKEN_TTL,
    algorithm: 'HS256',
  });
}

/**
 * New token for a session that is due for renewal, else null. `payload` is the verified
 * token of this request (so never an expired one); `user` must be read fresh from the DB,
 * not from the cache, so an archive or logout-all that just happened is seen.
 */
function renewToken(payload, user) {
  if (!payload?.iat || !user || user.isArchived) return null;
  if ((user.tokenVersion || 0) !== (payload.v || 0)) return null;
  // With a short JWT_TTL, renew at half its life so it still happens before expiry.
  const lifetime = payload.exp ? payload.exp - payload.iat : Infinity;
  const age = Math.floor(Date.now() / 1000) - payload.iat;
  return age > Math.min(RENEW_AFTER_SECONDS, lifetime / 2) ? signToken(user) : null;
}

function readToken(req) {
  const header = req.get('authorization') || '';
  const m = header.match(/^Bearer\s+(.+)$/i);
  if (m) return m[1].trim();
  // Only file downloads (<img src>, <a href>) may pass the token in the URL.
  if (req.allowQueryToken && typeof req.query.token === 'string') return req.query.token;
  return null;
}

// Tiny cache so we don't hit the DB for the user on every request.
const userCache = new Map();
const USER_CACHE_MS = 60 * 1000;

async function loadUser(id) {
  const hit = userCache.get(id);
  if (hit && hit.at > Date.now() - USER_CACHE_MS) return hit.user;
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, tokenVersion: true, isArchived: true } });
  userCache.set(id, { user, at: Date.now() });
  return user;
}

function clearUserCache(id) {
  if (id) userCache.delete(id);
  else userCache.clear();
}

const ARCHIVED_MESSAGE = 'Ye account band (archive) kiya ja chuka hai. Wapas chalu karne ke liye support se baat karein.';

function unauthorized(res, message = 'Login required', code = 'AUTH_REQUIRED') {
  return res.status(401).json({ success: false, error: message, code });
}

async function requireAuth(req, res, next) {
  const token = readToken(req);
  if (!token) {
    if (authMode() === 'transition') {
      req.authLegacy = true;
      return next();
    }
    return unauthorized(res);
  }
  let payload;
  try {
    payload = jwt.verify(token, getSecret(), { algorithms: ['HS256'] });
  } catch (err) {
    // The reason only, never the token. "invalid signature" on many requests right after a
    // deploy means JWT_SECRET changed; "jwt expired" means JWT_TTL ran out.
    console.warn(`[Auth] Token rejected: ${err.message}`);
    return unauthorized(res, 'Session expired. Please login again.', 'AUTH_INVALID');
  }
  try {
    const user = await loadUser(payload.sub);
    if (!user || (user.tokenVersion || 0) !== (payload.v || 0)) {
      console.warn(`[Auth] Token rejected: ${user ? 'signed out of all devices' : 'user not found'}`);
      return unauthorized(res, 'Session expired. Please login again.', 'AUTH_INVALID');
    }
    if (user.isArchived) {
      return unauthorized(res, ARCHIVED_MESSAGE, 'ACCOUNT_ARCHIVED');
    }
    req.user = user;
    req.userId = user.id;
    req.tokenPayload = payload;
    return next();
  } catch (err) {
    return next(err);
  }
}

// ─── Ownership ────────────────────────────────────────────────────────────────
// param / field name -> how to find the owning userId. Returning null = not found.
const OWNERS = {
  billId: (id) => prisma.bill.findUnique({ where: { id }, select: { userId: true } }),
  invoiceId: (id) => prisma.bill.findUnique({ where: { id }, select: { userId: true } }),
  itemId: (id) =>
    prisma.billItem.findUnique({ where: { id }, select: { bill: { select: { userId: true } } } }).then((r) => r && r.bill),
  distributorId: (id) => prisma.distributor.findUnique({ where: { id }, select: { userId: true } }),
  paymentId: (id) => prisma.payment.findUnique({ where: { id }, select: { userId: true } }),
  saleId: (id) => prisma.sale.findUnique({ where: { id }, select: { userId: true } }),
  productId: (id) => prisma.product.findUnique({ where: { id }, select: { userId: true } }),
  batchId: (id) =>
    prisma.productBatch.findUnique({ where: { id }, select: { product: { select: { userId: true } } } }).then((r) => r && r.product),
  patientId: (id) => prisma.patient.findUnique({ where: { id }, select: { userId: true } }),
  medicineId: (id) =>
    prisma.patientMedicine.findUnique({ where: { id }, select: { patient: { select: { userId: true } } } }).then((r) => r && r.patient),
  returnId: (id) => prisma.purchaseReturn.findUnique({ where: { id }, select: { userId: true } }),
  creditNoteId: (id) => prisma.creditNote.findUnique({ where: { id }, select: { userId: true } }),
  logId: (id) => prisma.emailProcessingLog.findUnique({ where: { id }, select: { userId: true } }),
};
// Top-level query/body fields that reference another record and must be the caller's.
const FIELD_OWNERS = {
  productId: OWNERS.productId,
  distributorId: OWNERS.distributorId,
  billId: OWNERS.billId,
  batchId: OWNERS.batchId,
  productBatchId: OWNERS.batchId,
  preferredBatchId: OWNERS.batchId,
  patientId: OWNERS.patientId,
  paymentId: OWNERS.paymentId,
  saleId: OWNERS.saleId,
};

function notFound(res) {
  return res.status(404).json({ success: false, error: 'Not found' });
}

function forbidden(res) {
  return res.status(403).json({ success: false, error: 'Not allowed for this account', code: 'AUTH_FORBIDDEN' });
}

async function ownedBy(lookup, id, userId) {
  if (typeof id !== 'string' || !id) return true; // nothing to check
  const row = await lookup(id);
  return !row || row.userId === userId; // missing rows are left to the handler (its own 404)
}

function ensureSelf(req, res, next, userId) {
  if (req.authLegacy) return next();
  if (userId !== req.userId) return forbidden(res);
  return next();
}

function ownershipParam(name) {
  return async (req, res, next, id) => {
    if (req.authLegacy) return next();
    try {
      const row = await OWNERS[name](id);
      if (row && row.userId !== req.userId) return notFound(res);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

function protectRouter(router) {
  router.param('userId', ensureSelf);
  for (const name of Object.keys(OWNERS)) router.param(name, ownershipParam(name));
  return router;
}

async function scopeRequest(req, res, next) {
  if (req.authLegacy) return next();
  try {
    for (const src of [req.query, req.body]) {
      if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
      const sent = src.userId !== undefined && src.userId !== null && src.userId !== '';
      if (sent && src.userId !== req.userId) return forbidden(res);
      // Query: always pin (some handlers only scope when userId is present). Body: only
      // when the client sent one, so handlers that pass req.body to Prisma are unchanged.
      if (src === req.query || sent) src.userId = req.userId;
      for (const [field, lookup] of Object.entries(FIELD_OWNERS)) {
        if (!(await ownedBy(lookup, src[field], req.userId))) return notFound(res);
      }
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  TOKEN_TTL,
  resolveTtl,
  signToken,
  renewToken,
  requireAuth,
  scopeRequest,
  protectRouter,
  clearUserCache,
  ARCHIVED_MESSAGE,
  authMode,
  getSecret,
  isProduction,
  OWNERS,
};
