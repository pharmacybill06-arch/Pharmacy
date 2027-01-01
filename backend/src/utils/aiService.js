/**
 * AI Service — provider-neutral bill parsing.
 *
 * Owns the prompts, the response normalization (normalizeBillData and its repair helpers)
 * and the two-pass reconciliation logic. The actual model calls all go through
 * openaiService; this module is what the rest of the app talks to, so swapping or adding
 * a provider later means touching openaiService and the three delegating functions at the
 * bottom of this file, nothing else.
 */

const { inferPackUnits } = require('./unitInference');
const { parseInvoiceDate } = require('./dateUtils');
const { isFutureIst } = require('./istDate');
const { PRICE_FIELDS, toNum, checkLine, withAmountBasis } = require('./linePrice');

const MAX_AI_LOG_CHARS = Number(process.env.AI_LOG_MAX_CHARS || 20000);

function truncateForLog(value, maxChars = MAX_AI_LOG_CHARS) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n...[truncated ${text.length - maxChars} chars]`;
}

function summarizeBillData(data = {}) {
  return {
    pharmacyName: data.pharmacyName || null,
    gstin: data.gstin || null,
    invoiceNumber: data.invoiceNumber || null,
    invoiceDate: data.invoiceDate || null,
    paymentType: data.paymentType || null,
    itemCount: Array.isArray(data.items) ? data.items.length : 0,
    subtotal: data.subtotal ?? null,
    discountAmount: data.discountAmount ?? null,
    cgst: data.cgst ?? null,
    sgst: data.sgst ?? null,
    totalGst: data.totalGst ?? null,
    roundOff: data.roundOff ?? null,
    grandTotal: data.grandTotal ?? null,
  };
}

function logAiFilledData(source, data) {
  const items = Array.isArray(data?.items) ? data.items : [];
  console.log(`[AIService] ${source} filled data summary: ${JSON.stringify(summarizeBillData(data))}`);
  console.log(`[AIService] ${source} filled fields:\n${truncateForLog(data)}`);

  if (items.length > 0) {
    const itemPreview = items.slice(0, 20).map((item, index) => ({
      index: index + 1,
      sn: item.sn ?? null,
      name: item.name ?? null,
      quantity: item.quantity ?? null,
      freeQuantity: item.freeQuantity ?? null,
      batchNumber: item.batchNumber ?? null,
      expiryDate: item.expiryDate ?? null,
      hsnCode: item.hsnCode ?? null,
      mrp: item.mrp ?? null,
      rate: item.rate ?? null,
      gstPercent: item.gstPercent ?? null,
      itemTotal: item.itemTotal ?? null,
    }));
    console.log(`[AIService] ${source} item preview: ${JSON.stringify(itemPreview, null, 2)}`);
  }
}

function logAiRawResponse(source, text) {
  console.log(`[AIService] ${source} raw response:\n${truncateForLog(text)}`);
}

function extractJsonObject(text) {
  let jsonText = String(text || '').trim();
  if (jsonText.startsWith('```json')) {
    jsonText = jsonText.replace(/```json\n?/g, '').replace(/```\n?$/g, '');
  } else if (jsonText.startsWith('```')) {
    jsonText = jsonText.replace(/```\n?/g, '').replace(/```\n?$/g, '');
  }

  const start = jsonText.indexOf('{');
  const end = jsonText.lastIndexOf('}');
  if (start !== -1 && end !== -1) {
    jsonText = jsonText.slice(start, end + 1);
  }

  return JSON.parse(jsonText);
}

/**
 * Prices as read from one item row. They travel in their own `linePrice` object and are
 * never touched by the repair steps in normalizeBillData: those steps change qty, rate and
 * amount until they agree, which would hide exactly the misreads the price check is for.
 */
function readLinePrice(raw = {}) {
  const source = raw.linePrice || { ...raw, lineAmount: raw.lineAmount ?? raw.itemTotal ?? raw.amount ?? raw.amt };
  const price = {};
  for (const field of PRICE_FIELDS) price[field] = toNum(source[field]);
  if (price.gstPercent === null) {
    const cgst = toNum(source.cgstPercent);
    const sgst = toNum(source.sgstPercent);
    if (cgst !== null || sgst !== null) price.gstPercent = (cgst || 0) + (sgst || 0);
  }
  return price;
}

/** Move the price columns of a vision row into `linePrice`; the rest of the row stays as it was. */
function splitLinePrice(row) {
  const { mrp, rate, discountPercent, schemePercent, gstPercent, lineAmount, otherMrp, ...rest } = row || {};
  return { ...rest, linePrice: readLinePrice({ mrp, rate, discountPercent, schemePercent, gstPercent, lineAmount }) };
}

/**
 * The standard OCR-text-to-JSON prompt used by the text parser.
 */
function getOcrTextPrompt(ocrText) {
  return `
You are an expert Indian pharmacy invoice parser. Parse the OCR text below into structured JSON.

Return ONLY valid JSON (no markdown, no extra text). If a value is missing, return null or 0.

IMPORTANT: "pharmacyName" must be the SELLER/DISTRIBUTOR/SUPPLIER name (the company who issued the invoice), NOT the buyer/customer.

Schema:
{
  "pharmacyName": string|null,
  "shopAddress": string|null,
  "phoneNumbers": string[]|null,
  "gstin": string|null,
  "dlNumber": string|null,
  "invoiceNumber": string|null,
  "invoiceDate": "DD-MM-YYYY"|null,
  "dueDate": "DD-MM-YYYY"|null,
  "paymentType": "cash"|"credit"|null,

  "items": [
    {
      "sn": number|null,
      "name": string|null,
      "quantity": number|null,
      "freeQuantity": number|null,
      "unit": string|null,
      "manufacturer": string|null,
      "batchNumber": string|null,
      "expiryDate": "DD-MM-YYYY"|null,
      "hsnCode": string|null,
      "mrp": number|null,
      "rate": number|null,
      "discount": number|null,
      "discountPercent": number|null,
      "schemePercent": number|null,
      "gstPercent": number|null,
      "sgstPercent": number|null,
      "cgstPercent": number|null,
      "itemTotal": number|null
    }
  ],

  "subtotal": number|null,
  "discountPercent": number|null,
  "discountAmount": number|null,
  "cgst": number|null,
  "sgst": number|null,
  "totalGst": number|null,
  "roundOff": number|null,
  "grandTotal": number|null
}

=== CRITICAL COLUMN-TO-FIELD ALIGNMENT RULES ===

STEP 1 - IDENTIFY THE TABLE HEADER ROW:
- Find the header row containing column keywords like: S.No, Item/Product/Particular, Pack/Packing, HSN, Batch, Expiry, Mfg, Qty, Free, Schm, MRP, Rate, Disc/Dis%, GST%, CGST, SGST, Amount/Amt/Net Amt/Value/Total
- The POSITION of each header determines which DATA VALUE goes into which field for EVERY item row
- Map each header to the correct field:
  * "S.No" / "SN" / "Sr" / "#" → sn
  * "Item" / "Product" / "Particular" / "Description" / "Medicine" → name
  * "Pack" / "Packing" / "Pkg" → unit (e.g. "10T" means strip of 10 tablets)
  * "HSN" / "HSN Code" → hsnCode
  * "Batch" / "B.No" / "Batch No" / "Lot" → batchNumber
  * "Expiry" / "Exp" / "Exp Dt" → expiryDate
  * "Mfg" / "Manufacturer" / "Company" → manufacturer
  * "Qty" / "Quantity" → quantity
  * "Free" / "Schm" / "Scheme" → freeQuantity if it is a count of units, schemePercent if it is a percentage (e.g. "10%")
  * "MRP" / "M.R.P" → mrp (Maximum Retail Price per unit). ONLY the column headed exactly "MRP". Ignore "OLD MRP" and "NPPA MRP" completely.
  * "Rate" / "Rt" / "Price" / "P.Rate" / "Pur Rate" / "Net Rate" → rate (per-unit selling/purchase price)
  * "Dis" / "Dis%" / "Disc" / "Disc%" / "Discount" → discountPercent (if %) or discount (if amount)
  * "GST%" / "Tax%" → gstPercent
  * "CGST" / "CGST%" → cgstPercent
  * "SGST" / "SGST%" → sgstPercent
  * "Amt" / "Amount" / "Net Amt" / "Value" / "Total" / "Net" → itemTotal

STEP 2 - FOR EACH ITEM ROW, READ VALUES BY COLUMN POSITION:
- Read each value in the SAME column position as its header
- DO NOT guess or shuffle values between columns
- If OCR merged columns, use context to separate (e.g. "100.00 12%" → rate=100.00, gstPercent=12)

STEP 3 - DISTINGUISH PRICE FIELDS PRECISELY (THIS IS THE MOST IMPORTANT STEP):
- MRP and Rate are TWO COMPLETELY DIFFERENT AND INDEPENDENT fields. NEVER mix them up.
- MRP = Maximum Retail Price (government-regulated price printed on medicine packaging). Read EXACTLY from the "MRP" column.
- Rate = Purchase/selling price per unit (the actual price charged by distributor). Read EXACTLY from the "Rate" / "P.Rate" / "Net Rate" column.
- MRP and Rate CAN have any relationship: MRP > Rate, MRP < Rate, or MRP = Rate. Do NOT assume MRP >= Rate.
- itemTotal = Line total amount from the "Amount" / "Amt" / "Net Amt" / "Value" column.
- CRITICAL: Read each value from its OWN column. If header says "MRP" → mrp. If "Rate" → rate. If "Amt" → itemTotal.
- If the bill has BOTH MRP and Rate columns, populate BOTH fields separately with exact values from each column.
- If only ONE price column labeled "MRP" → put in mrp field only, rate = null.
- If only ONE price column labeled "Rate"/"Price" → put in rate field only.
- If only ONE price column labeled "Amount"/"Amt"/"Value" → put in itemTotal only.
- NEVER put the line total into mrp or rate fields.
- NEVER put mrp or rate into itemTotal.
- NEVER swap MRP and Rate values based on which is larger.

STEP 4 - QUANTITY RULES:
- quantity = Qty column value (usually small integer 1-500)
- If qty=0/null but rate and itemTotal exist → quantity = round(itemTotal / rate)
- freeQuantity from "Free"/"Scheme" column

STEP 5 - TOTALS (extract EXACTLY as printed - do NOT recalculate):
- subtotal: "Sub Total" / "Subtotal" / "Taxable Amount"
- cgst: CGST amount (not %); sgst: SGST amount (not %)
- totalGst: "Total Tax" / "GST Amount" or cgst + sgst
- discountAmount: "Discount" amount in totals section
- roundOff: "Round Off" / "Adj"
- grandTotal: "Grand Total" / "Net Amount" / "Bill Amount"

STEP 6 - PAYMENT TYPE: lowercase "cash" or "credit"
STEP 7 - PHONE NUMBERS: array ["9876543210"]

OCR TEXT:
${ocrText}
`;
}

/**
 * Parse OCR text into structured bill data.
 * @param {string} ocrText - Raw OCR text from bill image
 * @returns {Promise<Object>} Parsed bill data
 */
async function parseOcrText(ocrText) {
  try {
    const { parseTextWithOpenAI } = require('./openaiService');
    const normalized = await parseTextWithOpenAI(ocrText);
    console.log('[AIService] ✓ Successfully parsed bill data with OpenAI text parser');
    console.log(`[AIService] Extracted: ${normalized.items?.length || 0} items`);
    logAiFilledData('OpenAI text parser', normalized);
    return normalized;
  } catch (error) {
    console.error('[AIService] ✗ Parsing failed:', error.message);
    throw new Error(`AI parsing failed: ${error.message}`);
  }
}

/**
 * Generic "prompt in, JSON out" call for non-bill AI features (product identity lookup,
 * etc). Goes through the same provider as the bill parsers, so AI availability is a
 * single question everywhere: is OPENAI_API_KEY set and working.
 * @param {string} prompt - Full prompt; must instruct the model to return JSON only
 * @param {Object} options
 * @param {string} options.label - Label used in logs
 * @param {number} options.temperature - Sampling temperature (default 0)
 * @returns {Promise<{ data: Object, source: 'openai' }>}
 */
async function generateStructuredJson(prompt, { label = 'structured JSON', temperature = 0 } = {}) {
  const { generateJsonWithOpenAI } = require('./openaiService');
  const data = await generateJsonWithOpenAI(prompt, { label, temperature });
  return { data, source: 'openai' };
}

/**
 * Normalize and validate parsed bill data
 */
function normalizeBillData(parsed, sourceText = '') {
  const items = Array.isArray(parsed.items) ? parsed.items : [];
  const ocrTotals = extractTotalsFromOcrText(sourceText);

  // Normalize payment type
  let paymentType = parsed.paymentType;
  if (typeof paymentType === 'string') {
    paymentType = paymentType.toLowerCase();
    if (paymentType.includes('credit')) paymentType = 'credit';
    else if (paymentType.includes('cash')) paymentType = 'cash';
  }

  // Normalize phone numbers (always array)
  let phoneNumbers = parsed.phoneNumbers;
  if (typeof phoneNumbers === 'string') {
    phoneNumbers = phoneNumbers
      .split(/[,\s]+/)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  if (!Array.isArray(phoneNumbers)) phoneNumbers = [];

  // Normalize items
  const normalizedItems = items.map((it, idx) => {
    let qty = toNumber(it.quantity ?? it.qty) || 0;
    let rate = toNumber(it.rate) || 0;
    let mrp = toNumber(it.mrp ?? it.nMrp ?? it.nmrp);
    const discount = toNumber(it.discount ?? it.dis);
    const rawItemTotal = toNumber(it.itemTotal ?? it.amount ?? it.amt);
    let itemTotal = rawItemTotal;
    let adjustPriority = 0;

    if (itemTotal == null || itemTotal === 0) {
      itemTotal = round2(qty * rate - (discount || 0));
    }

    if (rate > 0 && qty > 0 && itemTotal > 0) {
      const expectedTotal = round2(qty * rate);
      const qtyFromTotal = itemTotal / rate;

      if (expectedTotal > itemTotal * 2 && isPlausibleQuantity(qtyFromTotal)) {
        qty = Math.round(qtyFromTotal);
      } else if (itemTotal < expectedTotal * 0.5 && expectedTotal < (ocrTotals.grossTotal || ocrTotals.grandTotal || Number.MAX_SAFE_INTEGER)) {
        itemTotal = expectedTotal;
      }

      if (rate <= 5 && itemTotal / qty > 5) {
        rate = round2(itemTotal / qty);
      }
    } else if ((!qty || qty === 0) && rate > 0 && itemTotal > 0) {
      const qtyFromTotal = itemTotal / rate;
      if (isPlausibleQuantity(qtyFromTotal)) {
        qty = Math.round(qtyFromTotal);
      }
    }

    if ((!qty || qty === 0) && itemTotal > 0 && rate > 0 && rate <= 5) {
      qty = 1;
      rate = round2(itemTotal);
      adjustPriority += 3;
    }

    if (qty > 0 && rate > 0 && itemTotal > 0) {
      const ratio = itemTotal / (qty * rate);
      if (Math.abs(ratio - 10) < 0.2) {
        rate = round2(rate * 10);
        adjustPriority += 2;
      } else if (Math.abs(ratio - 100) < 0.2) {
        rate = round2(rate * 100);
        adjustPriority += 2;
      }
    }

    if (qty >= 100 && rate > 0 && itemTotal > 0) {
      const mergedQty = qty / 10;
      if (Number.isInteger(mergedQty) && Math.abs(itemTotal / rate - mergedQty) < 0.1) {
        qty = mergedQty;
        adjustPriority += 2;
      }
    }

    if (qty > 0 && rate > 0 && itemTotal > 0) {
      const expectedTotal = round2(qty * rate);
      if (Math.abs(expectedTotal - itemTotal) <= 0.5) {
        itemTotal = expectedTotal;
      }
    }

    if (String(it.itemTotal ?? it.amount ?? it.amt ?? '').replace(/[^\d]/g, '').length >= 4 && !String(it.itemTotal ?? it.amount ?? it.amt ?? '').includes('.')) {
      adjustPriority += 1;
    }

    const itemName = it.name || it.itemNamePacking || it.itemName || '';
    // Auto-suggest Unit 1 (pack) / Unit 2 (base) / conversion for the bill-confirm screen
    // — a suggestion only, the pharmacist always confirms/edits before it's saved.
    const packSuggestion = inferPackUnits(`${itemName} ${it.itemNamePacking || ''}`);

    return {
      sn: toNumber(it.sn) || idx + 1,
      name: itemName,
      quantity: qty,
      freeQuantity: toNumber(it.freeQuantity ?? it.free),
      unit: it.unit || inferUnit(itemName),
      suggestedPackLabel: packSuggestion.packLabel,
      suggestedBaseUnit: packSuggestion.baseUnit,
      suggestedPackSize: packSuggestion.packSize,

      // Preserve medicine identity fields
      manufacturer: it.manufacturer || it.mfr || undefined,
      batchNumber: it.batchNumber || it.batch || undefined,
      expiryDate: it.expiryDate || it.exp || undefined,
      hsnCode: it.hsnCode || it.hsn || undefined,

      // Prices
      mrp,
      rate,

      // Discount/taxes
      discount,
      discountPercent: toNumber(it.discountPercent),
      gstPercent: toNumber(it.gstPercent ?? it.gst) || inferGstPercent(it),
      sgstPercent: toNumber(it.sgstPercent ?? it.sgst),
      cgstPercent: toNumber(it.cgstPercent ?? it.cgst),

      // Prices exactly as read, for the line check on the review screen
      linePrice: readLinePrice(it),

      // Totals
      itemTotal: round2(itemTotal),
      __rawItemTotal: rawItemTotal,
      __adjustPriority: adjustPriority,
    };
  });

  reconcileItemTotalsToGross(normalizedItems, ocrTotals.grossTotal || repairMoneyAmount(toNumber(parsed.subtotal), undefined));
  normalizeDerivedLineValues(normalizedItems);
  repairItemTotalRemainder(normalizedItems, ocrTotals.grossTotal);
  normalizeDerivedLineValues(normalizedItems);

  normalizedItems.forEach((item) => {
    if (item.__rawItemTotal !== undefined) delete item.__rawItemTotal;
    if (item.__adjustPriority !== undefined) delete item.__adjustPriority;
  });

  const subtotalFromItems = round2(
    normalizedItems.reduce((sum, it) => sum + (Number(it.itemTotal) || 0), 0)
  );

  // Totals
  const grandTotal = repairMoneyAmount(toNumber(parsed.grandTotal), undefined, { preferCents: false });
  const cgst = ocrTotals.cgst ?? repairMoneyAmount(toNumber(parsed.cgst), grandTotal);
  const sgst = ocrTotals.sgst ?? repairMoneyAmount(toNumber(parsed.sgst), grandTotal);

  let totalGst = ocrTotals.totalGst ?? repairMoneyAmount(toNumber(parsed.totalGst), grandTotal);
  if (!totalGst) totalGst = cgst + sgst;

  let discountAmount = (ocrTotals.discountAmount ?? repairMoneyAmount(toNumber(parsed.discountAmount ?? parsed.discount), grandTotal)) || 0;
  let roundOff = repairMoneyAmount(toNumber(parsed.roundOff), grandTotal, { preferCents: false }) || 0;

  // For app calculations, subtotal means gross sum of item amounts.
  let subtotal = ocrTotals.grossTotal ?? repairMoneyAmount(toNumber(parsed.subtotal), grandTotal) ?? subtotalFromItems;
  if (!subtotal) subtotal = subtotalFromItems;

  if (!discountAmount && ocrTotals.taxableSubtotal && subtotal > ocrTotals.taxableSubtotal) {
    discountAmount = round2(subtotal - ocrTotals.taxableSubtotal);
  }

  // Grand total computed (fallback)
  let computedGrand = round2(subtotal + totalGst - discountAmount + roundOff);
  const finalGrandTotal = ocrTotals.grandTotal ?? grandTotal ?? computedGrand;
  const correctedRoundOff = round2(finalGrandTotal - (subtotal + totalGst - discountAmount));
  if (Math.abs(correctedRoundOff) <= 1) {
    roundOff = correctedRoundOff;
    computedGrand = finalGrandTotal;
  }

  // ── Deterministic format validation ────────────────────────────────────────
  const GSTIN_REGEX = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
  const rawGstin = parsed.gstin || '';
  const gstinValid = !rawGstin || GSTIN_REGEX.test(rawGstin.toUpperCase().trim());

  // Date sanity: reject future dates and nonsense dates
  function isValidBillDate(dateStr) {
    if (!dateStr) return true; // missing is handled elsewhere
    const date = parseInvoiceDate(dateStr);
    if (!date) return false;
    // IST calendar days — the server is on UTC, so a raw `date > now` flagged today's
    // bill as "future" between 00:00 and 05:30 IST.
    if (isFutureIst(date)) return false;
    return true;
  }
  const invoiceDateValid = isValidBillDate(parsed.invoiceDate);

  // Per-item cross-validation
  const expiryItems = normalizedItems.map((item, index) => {
    const reasons = [];

    // Missing field checks
    if (!item.name) reasons.push('Missing item name');
    if (!item.batchNumber) reasons.push('Missing batch number');
    if (!item.expiryDate) reasons.push('Missing expiry date');
    if (!item.quantity) reasons.push('Missing quantity');

    // qty × rate ≈ itemTotal cross-check (within 5% tolerance)
    const qty = Number(item.quantity) || 0;
    const rate = Number(item.rate) || 0;
    const total = Number(item.itemTotal) || 0;
    if (qty > 0 && rate > 0 && total > 0) {
      const expected = round2(qty * rate);
      const diff = Math.abs(expected - total);
      const tolerance = Math.max(expected * 0.05, 1); // 5% or ₹1 whichever is larger
      if (diff > tolerance) {
        reasons.push(`qty×rate (${expected}) does not match amount (${total})`);
      }
    }

    // Expiry date format: must be MM/YY, MM-YY, MM/YYYY, or DD-MM-YYYY
    const expRaw = item.expiryDate || '';
    const expValid = !expRaw || /^\d{1,2}[\/\-]\d{2,4}$/.test(expRaw) || /^\d{2}-\d{2}-\d{4}$/.test(expRaw);
    if (expRaw && !expValid) reasons.push('Expiry date format unrecognised');

    // Uncertainty flags from AI response (if model returned them)
    const uncertainFields = [];
    if (item._uncertain_batchNumber) { uncertainFields.push('batchNumber'); reasons.push('Batch number uncertain — verify in image'); }
    if (item._uncertain_expiryDate)  { uncertainFields.push('expiryDate');  reasons.push('Expiry date uncertain — verify in image'); }
    if (item._uncertain_quantity)    { uncertainFields.push('quantity');     reasons.push('Quantity uncertain — verify in image'); }
    if (item._uncertain_freeQuantity){ uncertainFields.push('freeQuantity'); reasons.push('Free quantity uncertain — verify in image'); }
    if (item._uncertain_rate)        { uncertainFields.push('rate');         reasons.push('Rate uncertain — verify in image'); }

    // Preserve every field normalizeBillData already computed for this item (unit,
    // freeQuantity, manufacturer, hsnCode, discount/GST fields, the pack-unit
    // suggestion, etc.) — this step only ADDS the needsReview/reviewReason/
    // uncertainFields annotations, it must never silently drop the rest.
    return {
      ...item,
      sn: item.sn || index + 1,
      name: item.name || '',
      batchNumber: item.batchNumber || undefined,
      expiryDate: item.expiryDate || undefined,
      quantity: item.quantity || 0,
      rate: item.rate || undefined,
      mrp: item.mrp || undefined,
      itemTotal: item.itemTotal || undefined,
      // The AI's first reading, kept next to the editable copy so a save can tell whether
      // the user had to correct anything.
      linePriceRead: { ...item.linePrice, quantity: item.quantity || 0, freeQuantity: item.freeQuantity ?? 0 },
      uncertainFields,
      needsReview: reasons.length > 0,
      reviewReason: reasons,
    };
  });

  // Totals cross-check: sum of item totals vs grand total
  const computedItemsSum = round2(expiryItems.reduce((s, it) => s + (Number(it.itemTotal) || 0), 0));
  const totalsMismatch =
    finalGrandTotal &&
    computedItemsSum > 0 &&
    Math.abs(computedItemsSum - finalGrandTotal) > Math.max(finalGrandTotal * 0.05, 2);

  // Header-level uncertain fields from AI (if returned)
  const headerUncertainFields = [];
  if (parsed._uncertain_invoiceNumber) headerUncertainFields.push('invoiceNumber');
  if (parsed._uncertain_gstin)         headerUncertainFields.push('gstin');
  if (parsed._uncertain_dlNumber)      headerUncertainFields.push('dlNumber');
  if (parsed._uncertain_pharmacyName)  headerUncertainFields.push('pharmacyName');

  // Force flag fields that fail deterministic checks
  if (!gstinValid && rawGstin) headerUncertainFields.push('gstin');
  if (!invoiceDateValid && parsed.invoiceDate) headerUncertainFields.push('invoiceDate');

  return {
    pharmacyName: parsed.pharmacyName || '',
    shopAddress: parsed.shopAddress || '',
    phoneNumbers,
    gstin: rawGstin,
    dlNumber: parsed.dlNumber || '',
    invoiceNumber: parsed.invoiceNumber || '',
    invoiceDate: parsed.invoiceDate || '',
    dueDate: parsed.dueDate || undefined,
    paymentType,
    items: expiryItems,
    // Validation signals
    headerUncertainFields,
    gstinValid,
    invoiceDateValid,
    totalsMismatch: totalsMismatch || false,
    computedItemsSum,
  };
}

// Helper functions
function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const cleaned = String(value).replace(/,/g, '').replace(/[^\d.-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return undefined;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

function normalizePrintedMoney(value) {
  const numeric = toNumber(value);
  if (numeric === undefined) return undefined;

  const text = String(value || '').trim();
  if (text.includes('.')) return round2(numeric);

  const digits = text.replace(/[^\d]/g, '');
  if (digits.length >= 4) return round2(Number(digits) / 100);
  return round2(numeric);
}

function repairMoneyAmount(value, reference, options = {}) {
  if (value === undefined || value === null) return undefined;
  let amount = Number(value);
  if (!Number.isFinite(amount)) return undefined;

  const preferCents = options.preferCents !== false;
  if (reference && amount > reference * 2) {
    if (amount / 100 <= reference * 1.25) return round2(amount / 100);
    if (amount / 10 <= reference * 1.25) return round2(amount / 10);
  }

  if (preferCents && amount >= 10000) return round2(amount / 100);
  return round2(amount);
}

function repairLineAmount(value, rate, quantity, reference) {
  if (value === undefined || value === null) return 0;
  const amount = Number(value);
  if (!Number.isFinite(amount)) return 0;

  const candidates = [amount, amount / 10, amount / 100]
    .filter((candidate) => Number.isFinite(candidate) && candidate > 0)
    .map(round2);

  if (reference) {
    const withinReference = candidates.filter((candidate) => candidate <= reference * 1.1);
    if (withinReference.length > 0 && amount > reference) {
      return chooseLineAmountCandidate(withinReference, rate, quantity);
    }
  }

  if (String(value).replace(/[^\d]/g, '').length >= 4 && !String(value).includes('.')) {
    return chooseLineAmountCandidate(candidates, rate, quantity);
  }

  return round2(amount);
}

function getLineAmountCandidates(item) {
  const base = item.__rawItemTotal ?? item.itemTotal ?? 0;
  const amount = Number(base);
  if (!Number.isFinite(amount) || amount <= 0) {
    return [round2(item.itemTotal || 0)];
  }

  const candidates = new Set([round2(amount)]);
  if (String(base).replace(/[^\d]/g, '').length >= 4 && !String(base).includes('.')) {
    candidates.add(round2(amount / 10));
    candidates.add(round2(amount / 100));
  }

  if (item.quantity > 0 && item.rate > 0) {
    candidates.add(round2(item.quantity * item.rate));
  }

  return [...candidates].filter((candidate) => candidate > 0).sort((a, b) => b - a);
}

function reconcileItemTotalsToGross(items, grossTotal) {
  if (!grossTotal || !Array.isArray(items) || items.length === 0) return;
  if (items.length > 14) return;

  const candidateSets = items.map(getLineAmountCandidates);
  let bestChoice = null;

  function walk(index, runningSum, chosen) {
    if (index === candidateSets.length) {
      const diff = Math.abs(round2(grossTotal - runningSum));
      if (!bestChoice || diff < bestChoice.diff) {
        bestChoice = { diff, chosen: [...chosen] };
      }
      return;
    }

    for (const candidate of candidateSets[index]) {
      chosen.push(candidate);
      walk(index + 1, round2(runningSum + candidate), chosen);
      chosen.pop();
    }
  }

  walk(0, 0, []);

  if (!bestChoice || bestChoice.diff > 2) return;

  items.forEach((item, index) => {
    item.itemTotal = round2(bestChoice.chosen[index]);
    if (item.quantity > 0 && item.itemTotal > 0) {
      const impliedRate = item.itemTotal / item.quantity;
      const rateRatio = item.rate > 0 ? impliedRate / item.rate : 0;
      if (!item.rate || item.rate <= 5 || Math.abs(rateRatio - 10) < 0.2 || Math.abs(rateRatio - 100) < 0.2) {
        item.rate = round2(impliedRate);
      }
    }
    if ((!item.quantity || item.quantity === 0) && item.rate > 0 && item.itemTotal > 0) {
      const qty = item.itemTotal / item.rate;
      if (isPlausibleQuantity(qty)) item.quantity = Math.round(qty);
    }
  });
}

function normalizeDerivedLineValues(items) {
  items.forEach((item) => {
    const qty = Number(item.quantity) || 0;
    const rate = Number(item.rate) || 0;
    const itemTotal = Number(item.itemTotal) || 0;

    if (qty >= 100 && rate > 0 && itemTotal > 0) {
      const mergedQty = qty / 10;
      if (Number.isInteger(mergedQty) && Math.abs(itemTotal / rate - mergedQty) < 0.1) {
        item.quantity = mergedQty;
      }
    }

    if ((!item.quantity || item.quantity === 0) && rate > 0 && itemTotal > 0) {
      const inferredQty = itemTotal / rate;
      if (isPlausibleQuantity(inferredQty)) {
        item.quantity = Math.round(inferredQty);
      }
    }

    if ((Number(item.quantity) || 0) > 0 && rate > 0 && itemTotal > 0) {
      const expected = round2((Number(item.quantity) || 0) * rate);
      if (Math.abs(expected - itemTotal) <= 0.5) {
        item.itemTotal = expected;
      }
    }
  });
}

function chooseLineAmountCandidate(candidates, rate, quantity) {
  if (!candidates.length) return 0;
  if (rate > 0) {
    const integerQtyCandidates = candidates
      .map((candidate) => ({
        candidate,
        qty: candidate / rate,
        integerDistance: Math.abs(candidate / rate - Math.round(candidate / rate)),
      }))
      .filter(({ qty }) => qty >= 1 && qty <= 500)
      .sort((a, b) => a.integerDistance - b.integerDistance || b.candidate - a.candidate);

    if (integerQtyCandidates.length > 0 && integerQtyCandidates[0].integerDistance < 0.05) {
      return integerQtyCandidates[0].candidate;
    }
  }

  if (quantity > 0 && rate > 0) {
    const expected = quantity * rate;
    return candidates
      .slice()
      .sort((a, b) => Math.abs(a - expected) - Math.abs(b - expected))[0];
  }

  return candidates[0];
}

function isPlausibleQuantity(value) {
  return Number.isFinite(value) && value >= 1 && value <= 500 && Math.abs(value - Math.round(value)) < 0.05;
}

function repairItemTotalRemainder(items, grossTotal) {
  if (!grossTotal || !items.length) return;

  const sum = round2(items.reduce((total, item) => total + (Number(item.itemTotal) || 0), 0));
  const difference = round2(grossTotal - sum);
  if (Math.abs(difference) === 0 || Math.abs(difference) > 1) return;

  const prioritized = items
    .map((item, index) => ({
      index,
      priority: Number(item.__adjustPriority) || 0,
      mismatch: Math.abs((Number(item.itemTotal) || 0) - ((Number(item.quantity) || 0) * (Number(item.rate) || 0))),
    }))
    .sort((a, b) => b.priority - a.priority || b.mismatch - a.mismatch || b.index - a.index);

  const adjustableIndex = items.findIndex((item) => {
    const total = Number(item.itemTotal) || 0;
    const qty = Number(item.quantity) || 0;
    const rate = Number(item.rate) || 0;
    return total > 0 && (!qty || !rate || Math.abs(total - qty * rate) > 0.01);
  });

  const index = adjustableIndex >= 0
    ? adjustableIndex
    : prioritized.find((entry) => items[entry.index] && (Number(items[entry.index].itemTotal) || 0) > 0)?.index ?? (items.length - 1);
  items[index].itemTotal = round2((Number(items[index].itemTotal) || 0) + difference);
}

function extractTotalsFromOcrText(text = '') {
  const totals = {};
  if (!text || typeof text !== 'string') return totals;

  const grandMatch = text.match(/GRAND\s*TOTAL[^\d]*(\d+(?:\.\d+)?)/i);
  if (grandMatch) totals.grandTotal = normalizePrintedMoney(grandMatch[1]);

  const subtotalMatches = [...text.matchAll(/SUB\s*TOTAL[^\d]*(\d+(?:\.\d+)?)/gi)];
  if (subtotalMatches.length > 0) {
    totals.taxableSubtotal = normalizePrintedMoney(subtotalMatches[subtotalMatches.length - 1][1]);
  }

  const sgstMatch = text.match(/SGST\s*PAY\w*[^\d]*(\d+(?:\.\d+)?)/i);
  if (sgstMatch) totals.sgst = normalizePrintedMoney(sgstMatch[1]);

  const cgstMatch = text.match(/CGST\s*PAY\w*[^\d]*(\d+(?:\.\d+)?)/i);
  if (cgstMatch) totals.cgst = normalizePrintedMoney(cgstMatch[1]);

  const gst5Line = text.split(/\r?\n/).find((line) => /GST\s*5\s*%/i.test(line));
  if (gst5Line) {
    const values = gst5Line.match(/\d+(?:\.\d+)?/g) || [];
    if (values.length >= 6) {
      const moneyValues = values.slice(1).map(normalizePrintedMoney);
      totals.grossTotal = moneyValues[0];
      totals.schemeAmount = moneyValues[1];
      totals.discountAmount = moneyValues[2];
      totals.sgst = moneyValues[3] ?? totals.sgst;
      totals.cgst = moneyValues[4] ?? totals.cgst;
      totals.totalGst = moneyValues[5];
    }
  }

  if (!totals.totalGst && (totals.sgst || totals.cgst)) {
    totals.totalGst = round2((totals.sgst || 0) + (totals.cgst || 0));
  }

  return totals;
}

function inferGstPercent(item) {
  const sgst = toNumber(item.sgstPercent ?? item.sgst) || 0;
  const cgst = toNumber(item.cgstPercent ?? item.cgst) || 0;
  return sgst + cgst || 0;
}

function inferUnit(name = '') {
  const t = name.toUpperCase();
  if (t.includes('SACHET')) return 'sachet';
  if (t.includes('TAB')) return 'tabs';
  if (t.includes('CAP')) return 'caps';
  if (t.includes('SYRUP')) return 'bottle';
  if (t.includes('STRIP')) return 'strip';
  return 'units';
}

/**
 * Parse a bill image with OpenAI Vision (metadata pass + double-read item-table pass).
 * If vision fails outright but OCR text is available, drop to the cheaper text parser
 * rather than failing the upload.
 */
async function parseImageWithVision(base64Image, mimeType = 'image/jpeg', ocrTextHint = '') {
  try {
    const { parseImageWithOpenAIVision } = require('./openaiService');
    return await parseImageWithOpenAIVision(base64Image, mimeType, ocrTextHint);
  } catch (openaiErr) {
    console.warn('[AIService] OpenAI Vision failed:', openaiErr.message);
  }

  if (ocrTextHint && ocrTextHint.trim().length > 10) {
    console.log('[AIService] Vision failed — falling back to the text parser with OCR text...');
    return parseOcrText(ocrTextHint);
  }

  throw new Error('All vision parsing methods failed. Try a clearer image.');
}

/**
 * The standard vision prompt
 */
function getVisionPrompt(ocrTextHint) {
  return `You are an expert Indian pharmacy/medical invoice parser with 100% precision.

TASK: Look at this pharmacy bill/invoice image VERY CAREFULLY and extract ALL data into structured JSON.

CRITICAL RULES:
1. Read EVERY column header in the table first: identify S.No, Item/Product, Pack, HSN, Batch, Expiry, Qty, Free, MRP, Rate/P.Rate, Disc%, GST%, Amount/Amt columns.
2. For EACH item row, read values STRICTLY from their column positions. DO NOT mix up columns.
3. MRP and Rate are DIFFERENT fields - read each from its own column.
4. "pharmacyName" = the SELLER/DISTRIBUTOR/SUPPLIER name at the top, NOT the buyer.
5. Read ALL items - do not skip any rows.
6. Read totals section: Subtotal, CGST, SGST, Discount, Round Off, Grand Total EXACTLY as printed.
7. Dates should be in DD-MM-YYYY format.
8. Read batch numbers and expiry dates carefully - these are critical for pharmacy records.

${ocrTextHint ? `\nHINT - OCR text extracted from this image (may contain errors, use image as primary source):\n${ocrTextHint}\n` : ''}

Return ONLY valid JSON matching this schema:
{
  "pharmacyName": string|null,
  "shopAddress": string|null,
  "phoneNumbers": string[]|null,
  "gstin": string|null,
  "dlNumber": string|null,
  "invoiceNumber": string|null,
  "invoiceDate": "DD-MM-YYYY"|null,
  "dueDate": "DD-MM-YYYY"|null,
  "paymentType": "cash"|"credit"|null,
  "items": [{
    "sn": number|null,
    "name": string,
    "quantity": number,
    "freeQuantity": number|null,
    "unit": string|null,
    "manufacturer": string|null,
    "batchNumber": string|null,
    "expiryDate": "DD-MM-YYYY"|null,
    "hsnCode": string|null,
    "mrp": number|null,
    "rate": number|null,
    "discount": number|null,
    "discountPercent": number|null,
    "gstPercent": number|null,
    "sgstPercent": number|null,
    "cgstPercent": number|null,
    "itemTotal": number|null
  }],
  "subtotal": number|null,
  "discountPercent": number|null,
  "discountAmount": number|null,
  "cgst": number|null,
  "sgst": number|null,
  "totalGst": number|null,
  "roundOff": number|null,
  "grandTotal": number|null
}`;
}

function getVisionMetadataPrompt(ocrTextHint) {
  return `You are reading an Indian pharmacy GST invoice image.

Extract ONLY seller, buyer, invoice metadata, and printed totals. Do NOT extract item rows.
Return ONLY valid JSON with this schema:
{
  "pharmacyName": string|null,
  "shopAddress": string|null,
  "phoneNumbers": string[]|null,
  "gstin": string|null,
  "dlNumber": string|null,
  "invoiceNumber": string|null,
  "invoiceDate": "DD-MM-YYYY"|null,
  "dueDate": "DD-MM-YYYY"|null,
  "paymentType": "cash"|"credit"|null,
  "subtotal": number|null,
  "discountPercent": number|null,
  "discountAmount": number|null,
  "cgst": number|null,
  "sgst": number|null,
  "totalGst": number|null,
  "roundOff": number|null,
  "grandTotal": number|null,
  "_uncertain_invoiceNumber": boolean,
  "_uncertain_gstin": boolean,
  "_uncertain_dlNumber": boolean,
  "_uncertain_pharmacyName": boolean
}

Rules:
- pharmacyName is the SELLER/SUPPLIER printed at top-left, not the buyer/customer.
- Totals must be copied from the printed totals section. Do not calculate.
- If a value is not visible, use null.
- CRITICAL UNCERTAINTY RULE: For invoiceNumber, gstin, dlNumber, and pharmacyName — if the image is
  blurry, the text is partially obscured, or you are guessing any digit/character, set the corresponding
  _uncertain_* field to true. Do NOT invent plausible-looking values; mark uncertain: true instead.
  Example: if invoice number digits are unclear → _uncertain_invoiceNumber: true.
  GSTIN must be exactly 15 characters matching pattern: 2 digits + 5 letters + 4 digits + 1 letter + 1 digit + Z + 1 alphanumeric.
  If extracted GSTIN doesn't match this pattern, set _uncertain_gstin: true.
${ocrTextHint ? `\nOCR hint, may contain mistakes:\n${ocrTextHint}\n` : ''}`;
}

function getVisionItemsPrompt(ocrTextHint) {
  return `You are reading the item table of an Indian pharmacy GST invoice image.

Extract EVERY printed item row from the table, from top to bottom. Return ONLY valid JSON:
{
  "columns": string[],
  "items": [
    {
      "sn": number|null,
      "quantity": number|null,
      "freeQuantity": number|null,
      "name": string|null,
      "batchNumber": string|null,
      "expiryDate": string|null,
      "mrp": number|null,
      "otherMrp": number|null,
      "rate": number|null,
      "discountPercent": number|null,
      "schemePercent": number|null,
      "gstPercent": number|null,
      "lineAmount": number|null,
      "_uncertain_batchNumber": boolean,
      "_uncertain_expiryDate": boolean,
      "_uncertain_quantity": boolean,
      "_uncertain_freeQuantity": boolean
    }
  ]
}

Rules:
- Read the table row-by-row visually from top to bottom. Ensure the items in the output array are in the EXACT SAME ORDER as they are printed in the table.
- First read the table header row and map each value by visual column position.
- Extract ONLY the fields in the schema. Ignore HSN and any other column.
- Expiry date is critical. Read Exp/Expiry/Exp Dt/Exp. columns carefully and format as MM/YY or MM/YYYY (or preserve the printed value if the full date is unclear).
- Quantity must come only from the QTY column. Do not use pack-size text inside the item name (e.g., 10TAB, 30x10) as quantity.

FREE / SCHEME QUANTITY (bonus units the distributor supplies at no charge):
- Look for a column headed "Free", "Free Qty", "Sch", "Schm", "Scheme", "Sch/Free", "Sch%/Free", "Bonus" or "Deal". Put its count in freeQuantity.
- freeQuantity is a COUNT OF UNITS, never a percentage. If the cell shows a percent sign, or the column is purely a discount percentage (e.g. "Sch%" alone with values like 5, 10, 12.5 that line up with a discount column), set freeQuantity to null — do NOT record a percentage as free units.
- A combined "Sch%/Free" header means two things share one heading. Use the value that is a plain whole count of units; if a single cell holds both (e.g. "5%+2"), take only the unit count (2).
- If the column exists but the cell is blank, 0, or "-", use 0. If there is no such column anywhere in the table, use null.
- Never fold free units into quantity. quantity is the CHARGED count from the QTY column only. Example: QTY 16 with Free 4 must be quantity=16, freeQuantity=4 — never quantity=20.
- If you cannot tell whether a number is free units or a percentage, set freeQuantity null and _uncertain_freeQuantity true.
- If the scheme column holds a percentage (a % sign, or values that are clearly a second discount), put it in schemePercent and leave freeQuantity as above.

PRICE COLUMNS (copy each printed number digit by digit; never calculate, correct or swap a value, a wrong-looking number must be copied as printed):
- mrp: ONLY from the column headed exactly "MRP" (or "M.R.P."). Many bills print "OLD MRP" and/or "NPPA MRP" columns beside it: those are NOT the MRP. Put a value from such a column in otherMrp, never in mrp. Example: MRP 112.40 and OLD MRP 119.90 on a row means mrp=112.40, otherMrp=119.90. Do not pick the larger one.
- rate: the distributor's price per unit, from "Rate" / "P.Rate" / "PTR" / "Trade Price" / "S.Rate". If there are several, use the one the line amount is calculated from.
- discountPercent: from "Dis%" / "Disc" / "CD%". schemePercent: from "Sch%" / "Scheme%", or a "Sch%/free" cell that shows a % sign ("2.00%" = 2). Both are percentages. Blank cell = 0. No such column = null.
- gstPercent: the TOTAL GST % of the row. If CGST % and SGST % are printed separately, add them. Nil rated = 0.
- lineAmount: the last money column of the row, "Amount" / "Amt" / "Net Amt" / "Value". A box printed beside the table (e.g. "Due Bills Detail" with old invoice numbers and dues) is NOT part of any row: never take a number from it.
- Read each value from its own column for THAT row. If a cell cannot be read, use null. Never fill it from another column.

OTHER RULES:
- Keep pack-size text inside the medicine name/unit. Example: "GPM SR 2 TAB 10TAB" can have quantity 20 if the QTY column says 20.
- Preserve the exact number of item rows visible in the table. Do not summarize or skip rows.
- If the table spans many rows, continue until the totals/class section begins.
- If a field is blank or not readable, use null rather than borrowing from a neighboring column.

ROW-ALIGNMENT DISCIPLINE (this is the most common source of errors — follow strictly):
- Process ONE row at a time, top to bottom. Before writing a row's batchNumber/expiryDate/quantity, re-verify each value is vertically aligned with THAT row's item name and S.No — not the row above or below it.
- Never let a value "carry over" or shift from an adjacent row. If a cell looks blank, it IS blank (null) — do not fill it with the neighboring row's value.
- After extracting all rows, do a self-check pass: compare each row's sn to its position in the array (1, 2, 3...) and confirm no two rows accidentally share the same batch/expiry/quantity combination unless the image genuinely shows that.

CHARACTER-LEVEL PRECISION (batch numbers and expiry dates are dense alphanumeric strings printed in small font — read character by character, left to right, not as a whole-word guess):
- Commonly confused character pairs to double-check: 0 vs O, 1 vs I vs l vs 7, 5 vs S, 6 vs G, 8 vs B vs 3, 2 vs Z.
- Batch numbers frequently mix letters and digits (e.g. "716SPBN5", "MFL0479") — verify the exact count of characters matches what's printed; a common error is dropping or duplicating one trailing digit.
- Expiry dates are usually MM/YY — verify BOTH the month and year digits individually against the image; do not assume a plausible-looking year, read the actual printed digit.
- If, after careful re-reading, you are still not fully confident in a character, mark that field's _uncertain_* flag true rather than guessing — a null with uncertain=true is far more useful than a confident wrong value.

UNCERTAINTY RULE: For each item, if batchNumber, expiryDate, quantity, or freeQuantity text is
blurry/partially obscured/ambiguous in the image, set the corresponding _uncertain_* field to true.
Do NOT guess a plausible value for an uncertain field — set null and mark uncertain.
If digits could be two different numbers (e.g. 0 vs 6, 1 vs 7), set _uncertain_* true.
${ocrTextHint ? `\nHINT - OCR text extracted from this image (may contain errors/be out of order, use image layout as primary source of truth for ordering and missing items):\n${ocrTextHint}\n` : ''}`;
}

function parseJsonResponse(text) {
  let jsonText = (text || '').trim();
  if (jsonText.startsWith('```json')) {
    jsonText = jsonText.replace(/```json\n?/g, '').replace(/```\n?$/g, '');
  } else if (jsonText.startsWith('```')) {
    jsonText = jsonText.replace(/```\n?/g, '').replace(/```\n?$/g, '');
  }

  const start = jsonText.indexOf('{');
  const end = jsonText.lastIndexOf('}');
  if (start !== -1 && end !== -1) {
    jsonText = jsonText.slice(start, end + 1);
  }

  return JSON.parse(jsonText);
}

function mergeParsedBill(metadata, itemResult) {
  return {
    ...metadata,
    items: Array.isArray(itemResult?.items) ? itemResult.items : [],
  };
}

function valuesMatch(a, b, { numeric = false } = {}) {
  if (numeric) {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isNaN(na) && Number.isNaN(nb)) return true;
    return na === nb;
  }
  const sa = String(a ?? '').trim().toUpperCase();
  const sb = String(b ?? '').trim().toUpperCase();
  return sa === sb;
}

/**
 * Reconcile two independent item-table extraction passes of the SAME image/prompt.
 * A field is only trusted as "certain" if both passes agree; disagreements are kept
 * (first pass's value, so the row isn't left blank) but flagged uncertain so the
 * existing needsReview UI surfaces them for human check, instead of silently
 * picking one possibly-wrong value.
 */
function reconcileItemPasses(itemsA = [], itemsB = []) {
  const maxLen = Math.max(itemsA.length, itemsB.length);
  if (itemsA.length !== itemsB.length) {
    console.warn(`[AIService] Item-table double-read row count mismatch: pass A=${itemsA.length}, pass B=${itemsB.length}`);
  }

  const basisOf = (items) => withAmountBasis(items.map((i) => ({ ...i?.linePrice, quantity: i?.quantity })))[0]?.amountBasis;
  const basisA = basisOf(itemsA);
  const basisB = basisOf(itemsB);

  const reconciled = [];
  for (let i = 0; i < maxLen; i++) {
    const a = itemsA[i];
    const b = itemsB[i];
    const hasBoth = !!a && !!b;

    const row = {
      sn: a?.sn ?? b?.sn,
      name: a?.name ?? b?.name,
      quantity: a?.quantity ?? b?.quantity,
      freeQuantity: a?.freeQuantity ?? b?.freeQuantity,
      batchNumber: a?.batchNumber ?? b?.batchNumber,
      expiryDate: a?.expiryDate ?? b?.expiryDate,
      _uncertain_batchNumber: !!a?._uncertain_batchNumber || !!b?._uncertain_batchNumber,
      _uncertain_expiryDate: !!a?._uncertain_expiryDate || !!b?._uncertain_expiryDate,
      _uncertain_quantity: !!a?._uncertain_quantity || !!b?._uncertain_quantity,
      _uncertain_freeQuantity: !!a?._uncertain_freeQuantity || !!b?._uncertain_freeQuantity,
      linePrice: a?.linePrice ?? b?.linePrice,
    };

    // Two readings are available anyway: if the prices of the first do not add up and the
    // second's do, take the second's.
    if (hasBoth && b.linePrice) {
      const passes = (p, amountBasis) =>
        checkLine({ ...p, quantity: row.quantity, freeQuantity: row.freeQuantity, amountBasis }).status === 'pass';
      if (!passes(a.linePrice, basisA) && passes(b.linePrice, basisB)) row.linePrice = b.linePrice;
    }

    if (!hasBoth) {
      // One pass didn't return this row at all — can't cross-verify, so don't trust it blindly.
      row._uncertain_batchNumber = true;
      row._uncertain_expiryDate = true;
      row._uncertain_quantity = true;
      console.warn(`[AIService] Row ${i + 1} only present in one pass — marking uncertain`);
    } else {
      if (!valuesMatch(a.quantity, b.quantity, { numeric: true })) {
        row._uncertain_quantity = true;
        console.log(`[AIService] Row ${i + 1} quantity disagreement: ${a.quantity} vs ${b.quantity}`);
      }
      // Free units go straight into stock, so a disagreement must surface for review.
      if (!valuesMatch(a.freeQuantity ?? 0, b.freeQuantity ?? 0, { numeric: true })) {
        row._uncertain_freeQuantity = true;
        console.log(`[AIService] Row ${i + 1} freeQuantity disagreement: ${a.freeQuantity} vs ${b.freeQuantity}`);
      }
      if (!valuesMatch(a.batchNumber, b.batchNumber)) {
        row._uncertain_batchNumber = true;
        console.log(`[AIService] Row ${i + 1} batchNumber disagreement: "${a.batchNumber}" vs "${b.batchNumber}"`);
      }
      if (!valuesMatch(a.expiryDate, b.expiryDate)) {
        row._uncertain_expiryDate = true;
        console.log(`[AIService] Row ${i + 1} expiryDate disagreement: "${a.expiryDate}" vs "${b.expiryDate}"`);
      }
    }

    reconciled.push(row);
  }

  return reconciled;
}

module.exports = {
  // Entry points — provider-agnostic, delegate to openaiService
  parseOcrText,
  parseImageWithVision,
  generateStructuredJson,

  // Shared prompts + normalization, used by openaiService and nanonetsService
  normalizeBillData,
  getOcrTextPrompt,
  getVisionMetadataPrompt,
  getVisionItemsPrompt,
  mergeParsedBill,
  parseJsonResponse,
  reconcileItemPasses,
  readLinePrice,
  splitLinePrice,
  logAiFilledData,
};
