/**
 * Line price check for a scanned purchase bill. Pure math: no AI call, no network.
 *
 * KEEP IN STEP: the same code lives in backend/src/utils, frontend/utils and
 * my-react-app/src/utils. backend/test/linePrice.test.js fails if the copies differ.
 *
 * A line is { quantity, freeQuantity, mrp, rate, discountPercent, schemePercent,
 * gstPercent, lineAmount }. quantity is the PAID quantity; free strips cost nothing.
 *
 * Distributors do not all print the same thing under AMOUNT, so a line may also carry
 * amountBasis, which withAmountBasis() works out from the whole bill:
 *   final      after discount, scheme and GST (the default)
 *   beforeGst  after discount and scheme, GST added at the bottom of the bill
 *   gross      rate x qty only, discount and GST both at the bottom
 */
const AMOUNT_TOLERANCE = 1; // rupees, per line and for the bill total

const PRICE_FIELDS = ['mrp', 'rate', 'discountPercent', 'schemePercent', 'gstPercent', 'lineAmount'];

function toNum(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const cleaned = String(value).replace(/[^\d.-]/g, '');
  if (!/\d/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const withinTolerance = (a, b) => Math.abs(a - b) <= AMOUNT_TOLERANCE + 1e-6;

const money = (n) => `₹${Number(n).toFixed(2)}`;
const plain = (n) => String(round2(n));

/** What the AMOUNT column should say, with the scheme % taken both ways. Only paid strips count. */
function expectedAmounts({ quantity, rate, discountPercent, schemePercent, gstPercent, amountBasis }) {
  const gross = quantity * rate;
  if (amountBasis === 'gross') return { sequential: round2(gross), additive: round2(gross) };
  const d = discountPercent / 100;
  const s = schemePercent / 100;
  const gst = amountBasis === 'beforeGst' ? 1 : 1 + gstPercent / 100;
  return {
    sequential: round2(gross * (1 - d) * (1 - s) * gst), // one after the other
    additive: round2(gross * (1 - d - s) * gst), // both % added first
  };
}

/** The way that lands closest to the printed amount. */
function closest(line, amount) {
  const { sequential, additive } = expectedAmounts(line);
  return Math.abs(additive - amount) < Math.abs(sequential - amount)
    ? { mode: 'additive', expected: additive }
    : { mode: 'sequential', expected: sequential };
}

function hasAnyPrice(line) {
  return PRICE_FIELDS.some((f) => toNum((line || {})[f]) !== null);
}

const numbersOf = (line) => ({
  quantity: toNum(line.quantity) || 0,
  rate: toNum(line.rate),
  discountPercent: toNum(line.discountPercent) || 0,
  schemePercent: toNum(line.schemePercent) || 0,
  gstPercent: toNum(line.gstPercent) || 0,
});

/**
 * What the AMOUNT column of this bill means. Decided by the bill, not by each line, so that
 * one misread line cannot pass by looking like another kind of bill. 'final' unless another
 * basis fits more lines, or every line fits both and the other is clearly nearer (4.7%
 * discount and 5% GST nearly cancel out, so both land within a rupee).
 */
function detectAmountBasis(lines) {
  const usable = (lines || [])
    .map((l) => ({ line: numbersOf(l || {}), amount: toNum((l || {}).lineAmount) }))
    .filter(({ line, amount }) => amount !== null && line.rate !== null && line.quantity > 0);
  const score = (amountBasis) => {
    const gaps = usable.map(({ line, amount }) => Math.abs(closest({ ...line, amountBasis }, amount).expected - amount));
    return { amountBasis, fits: gaps.filter((g) => g <= AMOUNT_TOLERANCE + 1e-6).length, gap: gaps.reduce((a, b) => a + b, 0) };
  };
  const slack = 0.01 * usable.length; // paise lost to rounding
  return ['beforeGst', 'gross'].map(score).reduce((best, other) => {
    const nearer = other.fits === usable.length && other.fits === best.fits && other.gap + slack < best.gap;
    return other.fits > best.fits || nearer ? other : best;
  }, score('final')).amountBasis;
}

/** The lines of one bill, each marked with what its amount means. */
function withAmountBasis(lines) {
  const amountBasis = detectAmountBasis(lines);
  return (lines || []).map((line) => ({ ...line, amountBasis }));
}

/** What the line really costs: the printed amount with any discount and GST left for the bottom of the bill. */
function payableAmount(line) {
  const amount = toNum(line.lineAmount);
  if (amount === null) return null;
  const { discountPercent, schemePercent, gstPercent } = numbersOf(line);
  const gst = 1 + gstPercent / 100;
  if (line.amountBasis === 'gross') return amount * (1 - discountPercent / 100) * (1 - schemePercent / 100) * gst;
  return line.amountBasis === 'beforeGst' ? amount * gst : amount;
}

/**
 * Landed cost of one strip: payable line amount / (paid + free), GST included;
 * excludeGst takes it out (shops that claim input credit).
 */
function netRate(line, { excludeGst = false } = {}) {
  const amount = payableAmount(line);
  const units = (toNum(line.quantity) || 0) + (toNum(line.freeQuantity) || 0);
  if (amount === null || units <= 0) return null;
  const gst = excludeGst ? 1 + (toNum(line.gstPercent) || 0) / 100 : 1;
  return round2(amount / gst / units);
}

/**
 * @returns {{status: 'pass'|'fail'|'empty', reasons: {code, text}[], mode, expected}}
 * 'empty' = no price on the line at all (typed by hand), nothing to check.
 */
function checkLine(raw) {
  const source = raw || {};
  const mrp = toNum(source.mrp);
  const rate = toNum(source.rate);
  const gst = toNum(source.gstPercent);
  const amount = toNum(source.lineAmount);
  const line = {
    quantity: toNum(source.quantity) || 0,
    freeQuantity: toNum(source.freeQuantity) || 0,
    rate,
    discountPercent: toNum(source.discountPercent) || 0,
    schemePercent: toNum(source.schemePercent) || 0,
    gstPercent: gst || 0,
    amountBasis: source.amountBasis,
  };
  if (!hasAnyPrice(source)) return { status: 'empty', reasons: [], mode: null, expected: null };

  const reasons = [];
  const add = (code, text) => reasons.push({ code, text });

  if (line.quantity + line.freeQuantity <= 0) add('QTY_MISSING', 'Qty nahi mili');
  if (mrp === null) add('MRP_MISSING', 'MRP nahi mila');
  if (rate === null) add('RATE_MISSING', 'Rate nahi mila');
  if (gst === null) add('GST_MISSING', 'GST % nahi mila (GST nahi hai to 0 likhein)');
  if (amount === null) add('AMOUNT_MISSING', 'Amount nahi mila');

  if (mrp !== null && rate !== null && rate >= mrp) {
    add('RATE_NOT_BELOW_MRP', `Rate ${money(rate)}, MRP ${money(mrp)} se kam nahi hai. Ulte to nahi?`);
  }

  let mode = null;
  let expected = null;
  if (rate !== null && amount !== null && line.quantity + line.freeQuantity > 0) {
    const best = closest(line, amount);
    expected = best.expected;
    if (withinTolerance(best.expected, amount)) {
      mode = line.discountPercent > 0 && line.schemePercent > 0 ? best.mode : 'sequential';
    } else if (gst !== null) {
      // Say what is off. Hints only: numbers are never changed on the user's behalf.
      const fits = (change) => withinTolerance(closest({ ...line, ...change }, amount).expected, amount);
      const base = `Hisaab ${money(best.expected)} banta hai, bill pe ${money(amount)} hai`;
      if (line.gstPercent > 0 && fits({ gstPercent: 0 })) {
        add('AMOUNT_BEFORE_GST', `${base}. Ye amount GST jodne se pehle ka lagta hai`);
      } else if (line.freeQuantity > 0 && !line.schemePercent && fits({ schemePercent: line.freeQuantity })) {
        add('AMOUNT_MISMATCH', `${base}. ${plain(line.freeQuantity)} shayad free strip nahi, ${plain(line.freeQuantity)}% scheme hai`);
      } else if (line.schemePercent > 0 && fits({ schemePercent: 0 })) {
        add('AMOUNT_MISMATCH', `${base}. ${plain(line.schemePercent)} shayad scheme % nahi, free strip hai`);
      } else {
        add('AMOUNT_MISMATCH', base);
      }
    }
  }

  return { status: reasons.length ? 'fail' : 'pass', reasons, mode, expected };
}

/** Warning only: the same batch came earlier with another MRP. */
function mrpWarning(mrp, previousMrp) {
  const now = toNum(mrp);
  const before = toNum(previousMrp);
  if (now === null || before === null || Math.abs(now - before) < 0.01) return null;
  return `Is batch ka MRP pehle ${money(before)} tha, ab ${money(now)} hai`;
}

const show = (n) => `₹${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** "Total ₹504": what the whole line costs after discount, scheme and GST. '' when not known. */
function costSummary(line) {
  const amount = payableAmount(line);
  return amount === null ? '' : `Total ₹${round2(amount).toFixed(2).replace(/\.00$/, '')}`;
}

/** "Rate ₹100 · Net ₹84 (5+1)" */
function rateSummary(line, options) {
  const rate = toNum(line.rate);
  const net = netRate(line, options);
  const paid = toNum(line.quantity) || 0;
  const free = toNum(line.freeQuantity) || 0;
  const parts = [`Rate ${rate === null ? '-' : show(rate)}`, `Net ${net === null ? '-' : show(net)}`];
  return parts.join(' · ') + (free > 0 ? ` (${plain(paid)}+${plain(free)})` : '');
}

/**
 * The total the user typed against the sum of what the lines cost.
 * @returns {{state: 'none'|'blank'|'match'|'diff', linesTotal, missing, diff, text}}
 */
function checkBillTotal(lines, userTotal) {
  const priced = (lines || []).filter(hasAnyPrice);
  const amounts = priced.map(payableAmount);
  const missing = amounts.filter((a) => a === null).length;
  const linesTotal = round2(amounts.reduce((sum, a) => sum + round2(a || 0), 0));
  const total = toNum(userTotal);
  const result = { linesTotal, missing, diff: null };
  if (!priced.length || missing === priced.length) return { ...result, state: 'none', text: '' };
  const basisText = {
    gross: ' Is bill me line ka amount discount aur GST se pehle ka hai, dono laga ke joda hai.',
    beforeGst: ' Is bill me line ka amount GST se pehle ka hai, GST laga ke joda hai.',
  }[priced[0]?.amountBasis] || '';
  const missingText = basisText + (missing ? ` ${missing} line ka amount khali hai.` : '');
  if (total === null) {
    return { ...result, state: 'blank', text: `Bill dekh ke total daalein, lines se milaan ho jayega.${missingText}` };
  }
  const diff = round2(Math.abs(total - linesTotal));
  if (withinTolerance(total, linesTotal)) {
    return { ...result, diff, state: 'match', text: `Total lines se match hai (lines ka jod ${money(linesTotal)}).${missingText}` };
  }
  const nearest = Math.round(diff);
  const shown = Math.abs(diff - nearest) < 0.05 ? nearest : diff.toFixed(2);
  return { ...result, diff, state: 'diff', text: `₹${shown} ka farak hai. Lines ka jod ${money(linesTotal)} hai.${missingText}` };
}

module.exports = { PRICE_FIELDS, withAmountBasis, toNum, checkLine, netRate, mrpWarning, rateSummary, costSummary, checkBillTotal, hasAnyPrice };
