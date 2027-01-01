/**
 * Pharmacy Branding: each shop's own name, logo and colour.
 *
 *   - Everything is read and written by the logged-in shop's userId only.
 *   - Uploading a logo only stores the picture; it is used once the shop saves it.
 *   - Every change adds a BrandingHistory row, so a bill printed again shows the name it
 *     was made with (brandingAt). Logo files are never deleted for the same reason.
 *   - A missing or broken logo never fails a page or PDF: the initials logo is used.
 */
const sharp = require('sharp');
const prisma = require('../models/prisma');
const clock = require('../utils/clock');
const storageService = require('./storageService');
const {
  THEMES, DEFAULT_THEME, LOGO_STYLES, DEFAULT_SHOP_NAME, makeInitials, cleanInitials,
} = require('../config/branding');

const LOGO_SIZE = 512;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LIMITS = { shopName: 120, shopAddress: 250, shopPhone: 40, drugLicence: 80 };
const FIELDS = ['shopName', 'shopAddress', 'shopPhone', 'drugLicence', 'logoInitials', 'logoStyle', 'logoPath', 'themeColor'];

function fail(message, field, status = 400) {
  return Object.assign(new Error(message), { status, field });
}

const pick = (row) => Object.fromEntries(FIELDS.map((f) => [f, row[f] ?? null]));

/** What the apps and PDFs use. Safe for shops that never set anything. */
function toBranding(row) {
  const shopName = String(row.shopName || '').trim();
  const autoInitials = makeInitials(shopName || DEFAULT_SHOP_NAME);
  const logoPath = row.logoPath || null;
  let logoStyle = LOGO_STYLES.includes(row.logoStyle) ? row.logoStyle : 'circle';
  if (logoStyle === 'upload' && !logoPath) logoStyle = 'circle';
  return {
    shopName: shopName || DEFAULT_SHOP_NAME,
    hasShopName: Boolean(shopName),
    address: row.shopAddress || null,
    phone: row.shopPhone || null,
    drugLicence: row.drugLicence || null,
    initials: row.logoInitials || autoInitials,
    customInitials: row.logoInitials || null,
    logoStyle,
    logoPath,
    themeColor: THEMES[row.themeColor] ? row.themeColor : DEFAULT_THEME,
  };
}

async function findUser(db, userId) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw fail('Account nahi mila', undefined, 404);
  return user;
}

async function getBranding(userId) {
  return toBranding(await findUser(prisma, userId));
}

/** The branding that was in use at `at`. Before the shop had a name, today's is used. */
async function brandingAt(userId, at) {
  const date = at ? new Date(at) : null;
  if (date && !Number.isNaN(date.getTime())) {
    const row = await prisma.brandingHistory.findFirst({
      where: { userId, validFrom: { lte: date } },
      orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }],
    });
    if (row?.data?.shopName) return toBranding(row.data);
  }
  return getBranding(userId);
}

function cleanText(value, field) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length > LIMITS[field]) throw fail(`${LIMITS[field]} letters se chhota likhein`, field);
  return text || null;
}

/** Only fields that were sent are changed. */
function validate(userId, input) {
  const data = {};
  if (input.shopName !== undefined) {
    data.shopName = cleanText(input.shopName, 'shopName');
    if (!data.shopName) throw fail('Pharmacy ka naam zaroori hai', 'shopName');
  }
  if (input.address !== undefined) data.shopAddress = cleanText(input.address, 'shopAddress');
  if (input.phone !== undefined) data.shopPhone = cleanText(input.phone, 'shopPhone');
  if (input.drugLicence !== undefined) data.drugLicence = cleanText(input.drugLicence, 'drugLicence');
  if (input.customInitials !== undefined) data.logoInitials = cleanInitials(input.customInitials) || null;
  if (input.logoStyle !== undefined) {
    if (!LOGO_STYLES.includes(input.logoStyle)) throw fail('Logo ka option sahi nahi hai', 'logoStyle');
    data.logoStyle = input.logoStyle;
  }
  if (input.themeColor !== undefined) {
    if (!Object.hasOwn(THEMES, input.themeColor)) throw fail('Ye colour available nahi hai', 'themeColor');
    data.themeColor = input.themeColor;
  }
  if (input.logoPath !== undefined) {
    // Only a file this shop uploaded through saveLogo()
    const m = /^\/uploads\/logos\/\d+-([^-/]+)-logo\.png$/.exec(String(input.logoPath || ''));
    if (input.logoPath && (!m || m[1] !== userId)) throw fail('Logo dobara upload karein', 'logoPath');
    data.logoPath = input.logoPath || null;
  }
  return data;
}

/** Write already-checked User columns (may include non-branding ones) and keep the history. */
async function applyChange(userId, data) {
  return prisma.$transaction(async (tx) => {
    const before = await findUser(tx, userId);
    const after = await tx.user.update({ where: { id: userId }, data });
    const old = pick(before);
    const now = pick(after);
    if (FIELDS.some((f) => old[f] !== now[f])) {
      if (!(await tx.brandingHistory.findFirst({ where: { userId }, select: { id: true } }))) {
        await tx.brandingHistory.create({ data: { userId, validFrom: before.createdAt, data: old } });
      }
      await tx.brandingHistory.create({ data: { userId, validFrom: clock.now(), data: now } });
    }
    return after;
  });
}

async function updateBranding(userId, input = {}) {
  const data = validate(userId, input);
  const current = await findUser(prisma, userId);
  const merged = { ...current, ...data };
  if (!String(merged.shopName || '').trim()) throw fail('Pharmacy ka naam zaroori hai', 'shopName');
  if (merged.logoStyle === 'upload' && !merged.logoPath) throw fail('Pehle logo upload karein', 'logoPath');
  return toBranding(await applyChange(userId, data));
}

// ─── Logo picture ────────────────────────────────────────────────────────────

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/**
 * Cut the chosen square out of the picture. `crop` is in fractions of the picture as the
 * user saw it: x of its width, y of its height, size of its width. The square may reach
 * past the edges (a wide logo that must fit whole); that part becomes white.
 */
async function cropLogo(buffer, crop) {
  let img;
  try {
    const opts = { limitInputPixels: 60_000_000 };
    const meta = await sharp(buffer, opts).metadata();
    if (!['png', 'jpeg'].includes(meta.format)) throw new Error(`format ${meta.format}`);
    // rotate(): phone photos carry their turn as a flag
    img = await sharp(buffer, opts).rotate().flatten({ background: '#ffffff' }).toColourspace('srgb').png().toBuffer({ resolveWithObject: true });
  } catch (err) {
    console.warn('[Branding] Logo not readable:', err.message);
    throw fail('Ye photo nahi khul rahi. PNG ya JPG chunein.', 'logo');
  }
  const { width: W, height: H } = img.info;
  const nums = [crop?.x, crop?.y, crop?.size].map(Number);
  const valid = crop && nums.every(Number.isFinite) && nums[2] > 0;
  const size = Math.round(valid ? clamp(nums[2] * W, 8, Math.max(W, H) * 1.5) : Math.max(W, H));
  const x = Math.round(valid ? nums[0] * W : (W - size) / 2);
  const y = Math.round(valid ? nums[1] * H : (H - size) / 2);

  const left = clamp(x, 0, W);
  const top = clamp(y, 0, H);
  const width = clamp(x + size, 0, W) - left;
  const height = clamp(y + size, 0, H) - top;
  if (width < 1 || height < 1) throw fail('Crop photo ke bahar hai. Dobara crop karein.', 'logo');

  const scale = LOGO_SIZE / size;
  const w = clamp(Math.round(width * scale), 1, LOGO_SIZE);
  const h = clamp(Math.round(height * scale), 1, LOGO_SIZE);
  const part = await sharp(img.data).extract({ left, top, width, height }).resize(w, h, { fit: 'fill' }).toBuffer();
  return sharp({ create: { width: LOGO_SIZE, height: LOGO_SIZE, channels: 3, background: '#ffffff' } })
    .composite([{
      input: part,
      left: clamp(Math.round((left - x) * scale), 0, LOGO_SIZE - w),
      top: clamp(Math.round((top - y) * scale), 0, LOGO_SIZE - h),
    }])
    .png()
    .toBuffer();
}

/** The fixed colour closest to the logo's main colour. Red, orange, yellow, black: charcoal. */
async function suggestTheme(buffer) {
  const { data } = await sharp(buffer).resize(48, 48, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const score = Object.fromEntries(Object.keys(THEMES).map((k) => [k, 0]));
  let coloured = 0;
  for (let i = 0; i < data.length; i += 3) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    if (max < 40 || d < 40 || d / max < 0.25) continue; // black, white, grey
    coloured += 1;
    let hue;
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue = (hue * 60 + 360) % 360;
    const weight = d / 255;
    if (hue >= 75 && hue < 150) score.green += weight;
    else if (hue >= 150 && hue < 190) score.teal += weight;
    else if (hue >= 190 && hue < 300) score[max < 150 || hue >= 255 ? 'navy' : 'blue'] += weight;
    else score.charcoal += weight;
  }
  if (coloured < 48 * 48 * 0.01) return 'charcoal';
  return Object.keys(score).reduce((best, k) => (score[k] > score[best] ? k : best));
}

/** Store a cropped logo. Nothing changes for the shop until it is saved with updateBranding. */
async function saveLogo(userId, file, crop) {
  if (!file?.buffer?.length) throw fail('Logo ki photo chunein', 'logo');
  const png = await cropLogo(file.buffer, crop);
  const logoPath = await storageService.saveUpload('logos', userId, { buffer: png, originalname: 'logo.png', mimetype: 'image/png' });
  return { logoPath, suggestedColor: await suggestTheme(png) };
}

/** PNG bytes of the uploaded logo, or null (then the initials logo is drawn). */
async function loadLogo(branding) {
  if (branding.logoStyle !== 'upload') return null;
  try {
    const found = await storageService.get(storageService.keyFromPath(branding.logoPath));
    if (!found) return null;
    const chunks = [];
    const stream = found.stream || require('fs').createReadStream(found.localPath);
    for await (const c of stream) chunks.push(c);
    const buffer = Buffer.concat(chunks);
    await sharp(buffer).metadata(); // throws when the file is damaged
    return buffer;
  } catch (err) {
    console.warn('[Branding] Logo could not be read, using initials:', err.message);
    return null;
  }
}

module.exports = {
  MAX_LOGO_BYTES, toBranding, getBranding, brandingAt, updateBranding, applyChange, saveLogo, suggestTheme, cropLogo, loadLogo,
};
