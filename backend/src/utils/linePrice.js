/**
 * Line price check for a scanned purchase bill. Pure math: no AI call, no network.
 *
 * KEEP IN STEP: the same code lives in backend/src/utils, frontend/utils and
 * my-react-app/src/utils. backend/test/linePrice.test.js fails if the copies differ.
 *
 * A line is { quantity, freeQuantity, mrp, rate, discountPercent, schemePercent,
 * gstPercent, lineAmount }. quantity is the PAID quantity; free strips cost nothing.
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

/** What the line should cost, with the scheme % taken both ways. Only paid strips count. */
function expectedAmounts({ quantity, rate, discountPercent, schemePercent, gstPercent }) {
  const gross = quantity * rate;
  const d = discountPercent / 100;
  const s = schemePercent / 100;
  const gst = 1 + gstPercent / 100;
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

/**
 * Landed cost of one strip: line amount / (paid + free). GST is inside the line amount;
 * excludeGst takes it out (shops that claim input credit).
 */
function netRate(line, { excludeGst = false } = {}) {
  const amount = toNum(line.lineAmount);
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

/** "Rate ₹100 · Net ₹84 (5+1)" */
function rateSummary(line, options) {
  const show = (n) => `₹${Number.isInteger(n) ? n : n.toFixed(2)}`;
  const rate = toNum(line.rate);
  const net = netRate(line, options);
  const paid = toNum(line.quantity) || 0;
  const free = toNum(line.freeQuantity) || 0;
  const parts = [`Rate ${rate === null ? '-' : show(rate)}`, `Net ${net === null ? '-' : show(net)}`];
  return parts.join(' · ') + (free > 0 ? ` (${plain(paid)}+${plain(free)})` : '');
}

/**
 * The total the user typed against the sum of the line amounts.
 * @returns {{state: 'none'|'blank'|'match'|'diff', linesTotal, missing, diff, text}}
 */
function checkBillTotal(lines, userTotal) {
  const priced = (lines || []).filter(hasAnyPrice);
  const amounts = priced.map((l) => toNum(l.lineAmount));
  const missing = amounts.filter((a) => a === null).length;
  const linesTotal = round2(amounts.reduce((sum, a) => sum + (a || 0), 0));
  const total = toNum(userTotal);
  const result = { linesTotal, missing, diff: null };
  if (!priced.length || missing === priced.length) return { ...result, state: 'none', text: '' };
  const missingText = missing ? ` ${missing} line ka amount khali hai.` : '';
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

module.exports = { PRICE_FIELDS, toNum, checkLine, netRate, mrpWarning, rateSummary, checkBillTotal, hasAnyPrice };
