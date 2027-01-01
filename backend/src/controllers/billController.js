const prisma = require('../models/prisma');
const path = require('path');
const fs = require('fs');
const productService = require('../services/productService');
const distributorService = require('../services/distributorService');
const billEditService = require('../services/billEditService');
const { PACK_LABELS, BASE_UNITS } = require('../utils/unitInference');
const { parseInvoiceDate } = require('../utils/dateUtils');
const { findDuplicateBill } = require('../services/billDuplicateService');
const batchService = require('../services/batchService');
const archiveService = require('../services/archiveService');
const billDetailsService = require('../services/billDetailsService');
const ledgerService = require('../services/ledgerService');
const linePriceService = require('../services/linePriceService');

// Errors thrown by the date/detail rules carry a status + code (+ field errors) for the app.
function sendRuleError(res, error) {
  if (!error || !error.status) return false;
  res.status(error.status).json({
    error: error.message,
    message: error.message,
    code: error.code,
    errors: error.errors || [],
    warnings: error.warnings || [],
  });
  return true;
}

// "₹X advance pada hai, is bill me adjust karein?" — only ever a question; never applied here.
async function onAccountPromptFor(billId) {
  try {
    return await ledgerService.buildOnAccountPrompt(billId);
  } catch (err) {
    console.warn('[BILL] On-account check failed (non-fatal):', err.message);
    return null;
  }
}

// Invoice/due dates arrive as DD-MM-YYYY (what the AI prompt asks for and what Indian
// invoices print). parseInvoiceDate reads them day-first and anchors to UTC midnight —
// see dateUtils for why `new Date(str)` must never be used on these.
const parseDateString = parseInvoiceDate;

// Helper function to parse a monetary amount, tolerating stray commas/currency symbols
function parseAmount(value) {
  if (value === undefined || value === null || value === '') return null;
  const num = typeof value === 'number' ? value : parseFloat(String(value).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? num : null;
}

function normalizeExpiryItem(item = {}, index = 0) {
  // Dual-unit capture (P3): the pharmacist confirms/edits Unit 1 (pack) / Unit 2 (base) /
  // conversion on the bill-confirm screen (pre-filled from the OCR auto-suggestion —
  // suggestedPackLabel/suggestedBaseUnit/suggestedPackSize — but never trusted blindly).
  // Falls back to the suggestion only if the item genuinely carries no confirmed value,
  // so an explicit blank from the user isn't silently overridden.
  const packLabel = PACK_LABELS.includes(item.packLabel)
    ? item.packLabel
    : PACK_LABELS.includes(item.suggestedPackLabel) ? item.suggestedPackLabel : null;
  const baseUnit = BASE_UNITS.includes(item.baseUnit)
    ? item.baseUnit
    : BASE_UNITS.includes(item.suggestedBaseUnit) ? item.suggestedBaseUnit : null;
  const packSizeRaw = item.packSize ?? item.suggestedPackSize;
  const packSize = Number.isInteger(packSizeRaw) && packSizeRaw > 0 ? packSizeRaw : null;

  return {
    serialNumber: item.sn || item.serialNumber ? parseInt(item.sn || item.serialNumber) : index + 1,
    name: item.name || item.itemName || '',
    batchNumber: item.batchNumber || item.batch || null,
    expiryDate: item.expiryDate || item.exp || null,
    quantity: item.quantity ? parseFloat(item.quantity) : 0,
    // Free/scheme units: charged at zero but they still land in stock, so they must be
    // persisted separately from quantity — batchService adds (quantity + freeQuantity).
    freeQuantity: item.freeQuantity != null && item.freeQuantity !== ''
      ? parseFloat(item.freeQuantity) || 0
      : null,
    rate: 0,
    itemTotal: 0,
    confidence: item.confidence || 1.0,
    packLabel,
    baseUnit,
    packSize
  };
}

/** BillItem create data for every line, with its prices and check result nested in. */
async function billItemCreates(userId, items) {
  const prices = await linePriceService.linePriceCreates(userId, items);
  return items.map((item, i) => ({ ...normalizeExpiryItem(item, i), ...prices[i] }));
}

// Save bill - accept already-reviewed parsed data from the mobile app.
exports.uploadBill = async (req, res) => {
  try {
    const { userId } = req.params;
    const { parsedData, ocrText, imageUri, ocrEngine, confirmOldDate } = req.body;

    // The user is on the review screen: invoice number + date are mandatory and the
    // date rules are enforced (future date blocked, due < invoice blocked, >12 months
    // asks for confirmation). Expiry-before-invoice is only a line warning.
    let dateWarnings = [];
    try {
      ({ warnings: dateWarnings } = billDetailsService.assertInteractiveBill(
        {
          invoiceNumber: parsedData?.invoiceNumber,
          invoiceDate: parsedData?.invoiceDate,
          dueDate: parsedData?.dueDate,
          items: parsedData?.items,
        },
        { confirmOldDate: !!confirmOldDate }
      ));
    } catch (ruleError) {
      if (sendRuleError(res, ruleError)) return;
      throw ruleError;
    }

    // Auto-create user if doesn't exist
    let user = await prisma.user.findUnique({
      where: { id: userId }
    });

    if (!user) {
      console.log(`[SAVE_BILL] Creating temporary user: ${userId}`);
      user = await prisma.user.create({
        data: {
          id: userId,
          email: `${userId}@temp.local`,
          name: 'Temporary User',
          phone: '+0000000000'
        }
      });
    }

    console.log(`[SAVE_BILL] Saving parsed bill data for user: ${userId}`);

    // ========== FIND OR CREATE DISTRIBUTOR ==========
    let distributorId = null;
    if (parsedData?.pharmacyName || parsedData?.distributor?.name) {
      try {
        const distributorData = {
          name: parsedData?.distributor?.name || parsedData?.pharmacyName,
          gstin: parsedData?.distributor?.gstin || parsedData?.gstin,
          phone: parsedData?.distributor?.phone || (parsedData?.phoneNumbers ? 
            (Array.isArray(parsedData.phoneNumbers) ? parsedData.phoneNumbers[0] : parsedData.phoneNumbers) : null),
          address: parsedData?.distributor?.address || parsedData?.shopAddress,
          dlNumber: parsedData?.distributor?.dlNumber || parsedData?.dlNumber
        };
        
        const distributor = await distributorService.findOrCreateDistributor(userId, distributorData);
        if (distributor) {
          distributorId = distributor.id;
          console.log(`[SAVE_BILL] Linked to distributor: ${distributor.name} (${distributor.id})`);
        }
      } catch (distError) {
        console.error('[SAVE_BILL] Distributor error (non-fatal):', distError.message);
      }
    }

    // ========== DUPLICATE INVOICE GUARD ==========
    // Re-scanning a bill already in the books would double-count its stock, so refuse
    // the save rather than creating a second copy. Checked after the distributor is
    // resolved, since the same number from a different supplier is a different bill.
    const duplicate = await findDuplicateBill(userId, distributorId, parsedData?.invoiceNumber);
    if (duplicate) {
      console.warn(`[SAVE_BILL] Duplicate invoice ${parsedData.invoiceNumber} — already saved as ${duplicate.id}`);
      return res.status(409).json({
        error: 'Duplicate invoice',
        message: `Invoice ${parsedData.invoiceNumber} from this distributor is already saved.`,
        duplicate: {
          billId: duplicate.id,
          invoiceNumber: duplicate.invoiceNumber,
          invoiceDate: duplicate.invoiceDate,
          grandTotal: duplicate.grandTotal,
          savedAt: duplicate.createdAt,
        },
      });
    }

    // Create bill record with normalized fields
    const bill = await prisma.bill.create({
      data: {
        userId,
        distributorId,  // Link to distributor
        fileName: parsedData?.invoiceNumber || 'bill.jpg',
        filePath: imageUri || '/temp/bill.jpg',
        fileSize: 0,
        mimeType: 'image/jpeg',
        
        // ========== PHARMACY DETAILS (LEGACY - for backward compatibility) ==========
        pharmacyName: parsedData?.pharmacyName || null,
        shopAddress: parsedData?.shopAddress || null,
        phoneNumbers: parsedData?.phoneNumbers ? JSON.stringify(parsedData.phoneNumbers) : null,
        
        // ========== INVOICE IDENTIFICATION ==========
        invoiceNumber: parsedData?.invoiceNumber || null,
        invoiceDate: parsedData?.invoiceDate ? parseDateString(parsedData.invoiceDate) : null,
        dueDate: parsedData?.dueDate ? parseDateString(parsedData.dueDate) : null,
        paymentType: parsedData?.paymentType || null,

        // ========== LEDGER ==========
        // Total payment captured on upload — feeds the distributor ledger as the bill's due amount
        grandTotal: parseAmount(parsedData?.grandTotal),

        // ========== CUSTOMER DETAILS ==========
        customerName: parsedData?.customerName || null,
        customerPhone: parsedData?.customerPhone || null,
        customerAddress: parsedData?.customerAddress || null,
        doctorName: parsedData?.doctorName || null,
        
        // ========== ADDITIONAL INFO ==========
        remarks: parsedData?.remarks || null,
        
        // ========== OCR & PROCESSING ==========
        rawOcrText: ocrText || null,
        ocrEngine: ocrEngine || 'vision-ai',
        aiParser: 'openai',
        processedAt: new Date(),
        status: 'completed',
        
        // Create items if they exist
        items: parsedData?.items ? {
          create: await billItemCreates(userId, parsedData.items)
        } : undefined
      },
      include: {
        items: true
      }
    });

    console.log(`[SAVE_BILL] ✓ Bill saved: ${bill.id}`);

    // ========== AUTO-SYNC PRODUCTS FROM BILL ITEMS ==========
    // Automatically create/update products catalog from parsed items
    if (bill.items && bill.items.length > 0) {
      try {
        console.log(`[SAVE_BILL] Syncing ${bill.items.length} items to product catalog...`);
        const syncResult = await productService.syncProductsFromBillItems(userId, bill.items);
        console.log(`[SAVE_BILL] ✓ Product sync: ${syncResult.created} created, ${syncResult.updated} updated, ${syncResult.linked} linked`);
      } catch (syncError) {
        // Don't fail the bill save if product sync fails
        console.error('[SAVE_BILL] Product sync warning:', syncError.message);
      }
    }

    res.status(201).json({
      message: 'Bill saved successfully',
      bill: {
        id: bill.id,
        fileName: bill.fileName,
        status: bill.status,
        createdAt: bill.createdAt
      },
      warnings: dateWarnings,
      onAccountPrompt: await onAccountPromptFor(bill.id),
    });

  } catch (error) {
    console.error('Error saving bill:', error.message);
    res.status(500).json({ error: 'Failed to save bill' });
  }
};

// Get all bills for a user
exports.getUserBills = async (req, res) => {
  try {
    const { userId } = req.params;
    const { search } = req.query;

    // Check if user exists
    const user = await prisma.user.findUnique({
      where: { id: userId }
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Invoice-number search. Matched case-insensitively against the number as printed;
    // separators are not stripped here because a partial query like "A017" should still
    // match "A-017863" — so the query is normalized and compared in JS below when it
    // contains anything other than letters and digits.
    const rawSearch = String(search || '').trim();
    const searchFilter = rawSearch
      ? { invoiceNumber: { contains: rawSearch, mode: 'insensitive' } }
      : {};

    // Get all bills for the user with normalized fields (exclude drafts)
    const bills = await prisma.bill.findMany({
      where: { userId, status: { not: 'draft' }, isArchived: false, ...searchFilter },
      include: {
        distributor: {
          select: {
            id: true,
            name: true,
            phone: true,
            gstin: true,
            address: true,
            dlNumber: true
          }
        },
        items: {
          select: {
            id: true,
            serialNumber: true,
            name: true,
            batchNumber: true,
            expiryDate: true,
            quantity: true,
            confidence: true
          }
        }
      },
      // Sorted by the date printed ON the bill, not when it was uploaded — a bill
      // entered today for yesterday's purchase belongs under today's. Bills whose date
      // could not be read sort last rather than first (Postgres defaults NULLs first on
      // DESC), and createdAt only breaks ties between bills sharing a date.
      orderBy: [
        { invoiceDate: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
      ]
    });

    // Widen the match when the query carries separators the stored number may not have
    // (or vice versa): "A-017863" should find "A017863".
    const normalize = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    let result = bills;
    if (rawSearch && normalize(rawSearch)) {
      const needle = normalize(rawSearch);
      const extra = await prisma.bill.findMany({
        where: { userId, status: { not: 'draft' }, isArchived: false, invoiceNumber: { not: null } },
        select: { id: true, invoiceNumber: true },
      });
      const alsoMatching = new Set(
        extra.filter((b) => normalize(b.invoiceNumber).includes(needle)).map((b) => b.id)
      );
      const haveIds = new Set(bills.map((b) => b.id));
      const missingIds = [...alsoMatching].filter((id) => !haveIds.has(id));
      if (missingIds.length > 0) {
        const more = await prisma.bill.findMany({
          where: { id: { in: missingIds } },
          include: {
            distributor: {
              select: { id: true, name: true, phone: true, gstin: true, address: true, dlNumber: true },
            },
            items: {
              select: {
                id: true, serialNumber: true, name: true, batchNumber: true,
                expiryDate: true, quantity: true, confidence: true,
              },
            },
          },
        });
        result = [...bills, ...more].sort((a, b) => {
          const ad = a.invoiceDate ? new Date(a.invoiceDate).getTime() : -Infinity;
          const bd = b.invoiceDate ? new Date(b.invoiceDate).getTime() : -Infinity;
          if (ad !== bd) return bd - ad;
          return new Date(b.createdAt) - new Date(a.createdAt);
        });
      }
    }

    res.json({
      message: 'User bills fetched successfully',
      total: result.length,
      search: rawSearch || undefined,
      bills: result
    });
  } catch (error) {
    console.error('Error fetching user bills:', error.message);
    res.status(500).json({ error: 'Failed to fetch user bills' });
  }
};

// Get single bill by ID
exports.getBillById = async (req, res) => {
  try {
    const { billId } = req.params;

    const bill = await prisma.bill.findUnique({
      where: { id: billId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true
          }
        },
        distributor: {
          select: {
            id: true,
            name: true,
            phone: true,
            gstin: true,
            address: true,
            dlNumber: true
          }
        },
        items: true
      }
    });

    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    res.json({
      message: 'Bill fetched successfully',
      bill
    });
  } catch (error) {
    console.error('Error fetching bill:', error.message);
    res.status(500).json({ error: 'Failed to fetch bill' });
  }
};

// Update bill metadata
exports.updateBill = async (req, res) => {
  try {
    const { billId } = req.params;
    const updateData = req.body;

    // Check if bill exists
    const bill = await prisma.bill.findUnique({
      where: { id: billId }
    });

    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    // Build update object with all normalized fields
    const data = {};
    
    // Distributor relation
    if (updateData.distributorId !== undefined) data.distributorId = updateData.distributorId;
    
    // Pharmacy details (legacy)
    if (updateData.pharmacyName !== undefined) data.pharmacyName = updateData.pharmacyName;
    if (updateData.shopAddress !== undefined) data.shopAddress = updateData.shopAddress;
    if (updateData.phoneNumbers !== undefined) {
      data.phoneNumbers = Array.isArray(updateData.phoneNumbers) 
        ? JSON.stringify(updateData.phoneNumbers) 
        : updateData.phoneNumbers;
    }
    
    // Invoice identification
    if (updateData.invoiceNumber !== undefined) data.invoiceNumber = updateData.invoiceNumber;
    if (updateData.invoiceDate !== undefined) data.invoiceDate = parseDateString(updateData.invoiceDate);
    if (updateData.dueDate !== undefined) data.dueDate = parseDateString(updateData.dueDate);

    // Editing a number onto an invoice that's already in the books is the same collision
    // as saving it twice — refuse it here too, ignoring this bill's own row.
    if (data.invoiceNumber !== undefined || data.distributorId !== undefined) {
      const targetDistributorId = data.distributorId !== undefined ? data.distributorId : bill.distributorId;
      const targetInvoiceNumber = data.invoiceNumber !== undefined ? data.invoiceNumber : bill.invoiceNumber;
      const clash = await findDuplicateBill(bill.userId, targetDistributorId, targetInvoiceNumber, billId);
      if (clash) {
        return res.status(409).json({
          error: 'Duplicate invoice',
          message: `Invoice ${targetInvoiceNumber} from this distributor is already saved.`,
          duplicate: {
            billId: clash.id,
            invoiceNumber: clash.invoiceNumber,
            invoiceDate: clash.invoiceDate,
            savedAt: clash.createdAt,
          },
        });
      }
    }

    // Date rules + "needs details" status on the header as it will be after this edit.
    let wasCompleted = false;
    if (data.invoiceNumber !== undefined || data.invoiceDate !== undefined || data.dueDate !== undefined) {
      const merged = { ...bill, ...data };
      if (data.invoiceDate !== undefined || data.dueDate !== undefined) {
        try {
          billDetailsService.assertInteractiveBill(
            { invoiceNumber: merged.invoiceNumber, invoiceDate: merged.invoiceDate, dueDate: merged.dueDate, items: updateData.items },
            { requireDetails: false, confirmOldDate: !!updateData.confirmOldDate || data.invoiceDate === undefined }
          );
        } catch (ruleError) {
          if (sendRuleError(res, ruleError)) return;
          throw ruleError;
        }
      }
      const nextStatus = billDetailsService.statusAfterEdit(bill.status, merged);
      if (nextStatus !== bill.status) data.status = nextStatus;
      wasCompleted = bill.status === 'needs_details' && nextStatus === 'completed';
    }

    // Ledger: grand total (Phase 1 — always manually confirmed by the user)
    if (updateData.grandTotal !== undefined) data.grandTotal = updateData.grandTotal === null ? null : parseFloat(updateData.grandTotal);

    // Customer details
    if (updateData.customerName !== undefined) data.customerName = updateData.customerName;
    if (updateData.customerPhone !== undefined) data.customerPhone = updateData.customerPhone;
    if (updateData.customerAddress !== undefined) data.customerAddress = updateData.customerAddress;
    if (updateData.doctorName !== undefined) data.doctorName = updateData.doctorName;
    
    // Additional info
    if (updateData.remarks !== undefined) data.remarks = updateData.remarks;

    // Update bill
    const updatedBill = await prisma.bill.update({
      where: { id: billId },
      data,
      include: {
        items: true
      }
    });

    res.json({
      message: 'Bill updated successfully',
      bill: updatedBill,
      onAccountPrompt: wasCompleted ? await onAccountPromptFor(billId) : null,
    });
  } catch (error) {
    console.error('Error updating bill:', error.message);
    res.status(500).json({ error: 'Failed to update bill' });
  }
};

// Delete bill (cascade delete bill items)
/**
 * GET /api/bills/:billId/delete-impact
 *
 * What would deleting this bill actually do? Returns the stock that would come back off
 * the shelf, so the confirm dialog can state the consequence instead of asking the user
 * to delete and find out.
 */
exports.getBillDeleteImpact = async (req, res) => {
  try {
    const { billId } = req.params;
    const bill = await prisma.bill.findUnique({
      where: { id: billId },
      include: { items: true, distributor: true },
    });
    if (!bill) return res.status(404).json({ error: 'Bill not found' });

    const linked = bill.items.filter((i) => i.productId && (i.batchNumber || '').trim());
    res.json({
      billId,
      invoiceNumber: bill.invoiceNumber,
      invoiceDate: bill.invoiceDate,
      distributorName: bill.distributor?.name || bill.pharmacyName || null,
      grandTotal: bill.grandTotal,
      itemCount: bill.items.length,
      // Lines that actually fed batch stock and will be reversed.
      stockAffectedCount: linked.length,
      stockLines: linked.map((i) => ({
        name: i.name,
        batchNumber: i.batchNumber,
        quantity: i.quantity,
        freeQuantity: i.freeQuantity,
        totalUnits: (Number(i.quantity) || 0) + (Number(i.freeQuantity) || 0),
      })),
    });
  } catch (error) {
    console.error('Error computing delete impact:', error.message);
    res.status(500).json({ error: 'Failed to compute delete impact' });
  }
};

/**
 * DELETE /api/bills/:billId  — archives, never deletes.
 *
 * Archiving a purchase bill also takes its goods back out of batch stock. Without that,
 * removing a wrongly-entered bill left phantom inventory behind permanently — the batch
 * quantities it added stayed on the shelf with nothing to account for them.
 * The whole bill (items, allocations, edit history) is copied to ArchivedRecord before it
 * leaves the live tables, and its photo is kept.
 */
exports.deleteBill = async (req, res) => {
  try {
    const { billId } = req.params;

    const bill = await prisma.bill.findUnique({
      where: { id: billId },
      include: { items: true },
    });

    // Bina GST bills are archive-only (POST /api/bills/non-gst/:billId/archive).
    if (bill && bill.isNonGst) {
      return res.status(409).json({ error: 'Bina GST bill delete nahi hota, archive karein', code: 'ARCHIVE_ONLY' });
    }
    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    // Reverse stock and archive the bill atomically — a half-done archive would leave
    // stock reversed for a bill that is still live, or vice versa.
    const stockResult = await prisma.$transaction(async (tx) => {
      const reversal = bill.billType === 'purchase'
        ? await batchService.reverseBatchesFromBillItems(tx, bill.items)
        : { adjusted: 0, archived: 0, warnings: [], productIds: [] };

      await archiveService.archiveBill(tx, { billId, reason: 'user_delete' });
      return reversal;
    });

    console.log(
      `[DELETE_BILL] Archived ${billId} (invoice ${bill.invoiceNumber || 'n/a'}) — ` +
      `${stockResult.adjusted} batch(es) adjusted, ${stockResult.archived} archived`
    );

    res.json({
      message: 'Bill archived successfully',
      archived: true,
      stock: {
        batchesAdjusted: stockResult.adjusted,
        batchesArchived: stockResult.archived,
        warnings: stockResult.warnings,
      },
    });
  } catch (error) {
    console.error('Error deleting bill:', error.message);
    res.status(500).json({ error: 'Failed to delete bill' });
  }
};

// Add bill item to a bill
exports.addBillItem = async (req, res) => {
  try {
    const { billId } = req.params;
    const itemData = req.body;

    // Check if bill exists
    const bill = await prisma.bill.findUnique({
      where: { id: billId }
    });

    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    // Create bill item with normalized fields
    const billItem = await prisma.billItem.create({
      data: { billId, ...normalizeExpiryItem(itemData) }
    });

    res.status(201).json({
      message: 'Bill item added successfully',
      billItem
    });
  } catch (error) {
    console.error('Error adding bill item:', error.message);
    res.status(500).json({ error: 'Failed to add bill item' });
  }
};

// Get bill items for a bill
exports.getBillItems = async (req, res) => {
  try {
    const { billId } = req.params;

    // Check if bill exists
    const bill = await prisma.bill.findUnique({
      where: { id: billId }
    });

    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    // Get bill items
    const items = await prisma.billItem.findMany({
      where: { billId },
      orderBy: { createdAt: 'asc' }
    });

    res.json({
      message: 'Bill items fetched successfully',
      total: items.length,
      items
    });
  } catch (error) {
    console.error('Error fetching bill items:', error.message);
    res.status(500).json({ error: 'Failed to fetch bill items' });
  }
};

// ========== DRAFT ENDPOINTS ==========

// Save bill as draft (no product sync, no distributor creation)
exports.saveDraft = async (req, res) => {
  try {
    const { userId } = req.params;
    const { parsedData, ocrText, imageUri, ocrEngine } = req.body;

    // Auto-create user if doesn't exist
    let user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      console.log(`[SAVE_DRAFT] Creating temporary user: ${userId}`);
      user = await prisma.user.create({
        data: {
          id: userId,
          email: `${userId}@temp.local`,
          name: 'Temporary User',
          phone: '+0000000000'
        }
      });
    }

    console.log(`[SAVE_DRAFT] Saving draft for user: ${userId}`);

    const bill = await prisma.bill.create({
      data: {
        userId,
        fileName: parsedData?.invoiceNumber || 'draft',
        filePath: imageUri || '/temp/draft',
        fileSize: 0,
        mimeType: 'image/jpeg',
        status: 'draft',

        // Pharmacy details
        pharmacyName: parsedData?.pharmacyName || null,
        shopAddress: parsedData?.shopAddress || null,
        phoneNumbers: parsedData?.phoneNumbers ? JSON.stringify(parsedData.phoneNumbers) : null,

        // Invoice identification
        invoiceNumber: parsedData?.invoiceNumber || null,
        invoiceDate: parsedData?.invoiceDate ? parseDateString(parsedData.invoiceDate) : null,
        dueDate: parsedData?.dueDate ? parseDateString(parsedData.dueDate) : null,
        paymentType: parsedData?.paymentType || null,

        // Ledger: total payment (feeds the distributor ledger once the draft is converted)
        grandTotal: parseAmount(parsedData?.grandTotal),

        // Customer details
        customerName: parsedData?.customerName || null,
        customerPhone: parsedData?.customerPhone || null,
        customerAddress: parsedData?.customerAddress || null,
        doctorName: parsedData?.doctorName || null,

        // Additional info
        remarks: parsedData?.remarks || null,

        // OCR data
        rawOcrText: ocrText || null,
        ocrEngine: ocrEngine || 'vision-ai',
        aiParser: 'openai',

        // Items
        items: parsedData?.items ? {
          create: await billItemCreates(userId, parsedData.items)
        } : undefined
      },
      include: { items: true }
    });

    console.log(`[SAVE_DRAFT] ✓ Draft saved: ${bill.id}`);

    res.status(201).json({
      message: 'Draft saved successfully',
      bill: {
        id: bill.id,
        fileName: bill.fileName,
        status: bill.status,
        createdAt: bill.createdAt
      }
    });
  } catch (error) {
    console.error('Error saving draft:', error.message);
    res.status(500).json({ error: 'Failed to save draft' });
  }
};

// Get all drafts for a user
exports.getUserDrafts = async (req, res) => {
  try {
    const { userId } = req.params;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const drafts = await prisma.bill.findMany({
      where: { userId, status: 'draft' },
      include: {
        distributor: {
          select: { id: true, name: true, phone: true, gstin: true, address: true, dlNumber: true }
        },
        items: {
          select: {
            id: true, serialNumber: true, name: true,
            batchNumber: true, expiryDate: true,
            quantity: true, freeQuantity: true, confidence: true,
            linePrice: true
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json({
      message: 'Drafts fetched successfully',
      total: drafts.length,
      drafts
    });
  } catch (error) {
    console.error('Error fetching drafts:', error.message);
    res.status(500).json({ error: 'Failed to fetch drafts' });
  }
};

// Convert a draft to a completed bill (with distributor & product sync)
exports.convertDraft = async (req, res) => {
  try {
    const { billId } = req.params;
    const { parsedData } = req.body;

    const bill = await prisma.bill.findUnique({
      where: { id: billId },
      include: { items: true }
    });

    if (!bill) {
      return res.status(404).json({ error: 'Draft not found' });
    }

    if (bill.status !== 'draft') {
      return res.status(400).json({ error: 'Bill is not a draft' });
    }

    // Converting a draft is an interactive "this is a real bill now" step — same rules
    // as a direct save.
    try {
      billDetailsService.assertInteractiveBill(
        {
          invoiceNumber: parsedData?.invoiceNumber || bill.invoiceNumber,
          invoiceDate: parsedData?.invoiceDate || bill.invoiceDate,
          dueDate: parsedData?.dueDate || bill.dueDate,
          items: parsedData?.items || bill.items,
        },
        { confirmOldDate: !!req.body.confirmOldDate }
      );
    } catch (ruleError) {
      if (sendRuleError(res, ruleError)) return;
      throw ruleError;
    }

    // Find or create distributor
    let distributorId = null;
    const distName = parsedData?.pharmacyName || bill.pharmacyName;
    if (distName) {
      try {
        const distributorData = {
          name: parsedData?.distributor?.name || distName,
          gstin: parsedData?.distributor?.gstin || parsedData?.gstin || null,
          phone: parsedData?.distributor?.phone || null,
          address: parsedData?.distributor?.address || parsedData?.shopAddress || bill.shopAddress || null,
          dlNumber: parsedData?.distributor?.dlNumber || null
        };
        const distributor = await distributorService.findOrCreateDistributor(bill.userId, distributorData);
        if (distributor) distributorId = distributor.id;
      } catch (distError) {
        console.error('[CONVERT_DRAFT] Distributor error (non-fatal):', distError.message);
      }
    }

    // Converting a draft is the point it becomes a real bill and feeds stock, so apply
    // the same duplicate guard as a direct save — excluding the draft's own row.
    const draftInvoiceNumber = parsedData?.invoiceNumber || bill.invoiceNumber;
    const draftDuplicate = await findDuplicateBill(bill.userId, distributorId, draftInvoiceNumber, billId);
    if (draftDuplicate) {
      console.warn(`[CONVERT_DRAFT] Duplicate invoice ${draftInvoiceNumber} — already saved as ${draftDuplicate.id}`);
      return res.status(409).json({
        error: 'Duplicate invoice',
        message: `Invoice ${draftInvoiceNumber} from this distributor is already saved. The draft was left untouched.`,
        duplicate: {
          billId: draftDuplicate.id,
          invoiceNumber: draftDuplicate.invoiceNumber,
          invoiceDate: draftDuplicate.invoiceDate,
          grandTotal: draftDuplicate.grandTotal,
          savedAt: draftDuplicate.createdAt,
        },
      });
    }

    // If parsedData has updated items, delete old items and create new ones
    if (parsedData?.items && parsedData.items.length > 0) {
      const creates = await billItemCreates(bill.userId, parsedData.items);

      // Delete existing items
      await prisma.billItem.deleteMany({ where: { billId } });

      // Create new items (nested, because prices hang off each item)
      await prisma.bill.update({ where: { id: billId }, data: { items: { create: creates } } });
    }

    // Update the bill to completed
    const updatedBill = await prisma.bill.update({
      where: { id: billId },
      data: {
        status: 'completed',
        distributorId,
        processedAt: new Date(),
        // Update fields from parsedData if provided
        ...(parsedData?.pharmacyName && { pharmacyName: parsedData.pharmacyName }),
        ...(parsedData?.shopAddress && { shopAddress: parsedData.shopAddress }),
        ...(parsedData?.invoiceNumber && { invoiceNumber: parsedData.invoiceNumber }),
        ...(parsedData?.invoiceDate && { invoiceDate: parseDateString(parsedData.invoiceDate) }),
        ...(parsedData?.dueDate && { dueDate: parseDateString(parsedData.dueDate) }),
        ...(parsedData?.paymentType && { paymentType: parsedData.paymentType }),
        ...(parsedData?.grandTotal !== undefined && { grandTotal: parseAmount(parsedData.grandTotal) }),
      },
      include: { items: true }
    });

    // Sync products from bill items
    if (updatedBill.items && updatedBill.items.length > 0) {
      try {
        const syncResult = await productService.syncProductsFromBillItems(bill.userId, updatedBill.items);
        console.log(`[CONVERT_DRAFT] ✓ Product sync: ${syncResult.created} created, ${syncResult.updated} updated`);
      } catch (syncError) {
        console.error('[CONVERT_DRAFT] Product sync warning:', syncError.message);
      }
    }

    console.log(`[CONVERT_DRAFT] ✓ Draft ${billId} converted to bill`);

    res.json({
      message: 'Draft converted to bill successfully',
      bill: updatedBill,
      onAccountPrompt: await onAccountPromptFor(billId),
    });
  } catch (error) {
    console.error('Error converting draft:', error.message);
    res.status(500).json({ error: 'Failed to convert draft' });
  }
};

// Delete bill item — archives the line (copy in ArchivedRecord), never hard-deletes.
exports.deleteBillItem = async (req, res) => {
  try {
    const { itemId } = req.params;

    const record = await prisma.$transaction((tx) => archiveService.archiveBillItem(tx, { itemId }));
    if (!record) {
      return res.status(404).json({ error: 'Bill item not found' });
    }

    res.json({
      message: 'Bill item archived successfully',
      archived: true,
    });
  } catch (error) {
    console.error('Error archiving bill item:', error.message);
    res.status(500).json({ error: 'Failed to delete bill item' });
  }
};

// ============================================
// WHOLE-BILL EDIT (P5) — header + line items, audit-logged
// ============================================

// Edit bill header: invoiceNumber, invoiceDate, dueDate, distributorId.
// The fastest path for the most common real-world edit — a wrong date — is just
// PATCH { invoiceDate: '...' }.
exports.updateBillHeaderFields = async (req, res) => {
  try {
    const { billId } = req.params;
    const result = await billEditService.updateBillHeader(billId, req.body);
    res.json({
      message: result.diffs.length > 0 ? 'Bill updated' : 'No changes',
      bill: result.bill,
      changes: result.diffs,
      warnings: result.warnings,
      // Filling in a "Needs details" bill makes it a real bill — ask about advance money.
      onAccountPrompt: result.completedNow ? await onAccountPromptFor(billId) : null,
    });
  } catch (error) {
    console.error('[BILL EDIT] Header update error:', error.message);
    if (sendRuleError(res, error)) return;
    if (error.message === 'Bill not found') return res.status(404).json({ error: error.message });
    res.status(500).json({ error: 'Failed to update bill' });
  }
};

// Edit a single line item: name, productId (re-link to a different catalog product),
// batchNumber, expiryDate, quantity, mrp, rate.
// Propagates batch/expiry corrections, quantity deltas, and product re-links to the
// linked ProductBatch.
exports.updateBillItemFields = async (req, res) => {
  try {
    const { itemId } = req.params;
    const result = await billEditService.updateBillItem(itemId, req.body);
    res.json({
      message: result.diffs.length > 0 ? 'Bill item updated' : 'No changes',
      billItem: result.billItem,
      changes: result.diffs,
      warnings: result.warnings,
    });
  } catch (error) {
    console.error('[BILL EDIT] Item update error:', error.message);
    if (error.message === 'Bill item not found') return res.status(404).json({ error: error.message });
    res.status(500).json({ error: 'Failed to update bill item' });
  }
};

// Full before/after audit trail for a bill (header + every line item edit)
exports.getBillEditHistory = async (req, res) => {
  try {
    const { billId } = req.params;
    const history = await billEditService.getBillEditHistory(billId);
    res.json({ message: 'Edit history fetched', history });
  } catch (error) {
    console.error('[BILL EDIT] History fetch error:', error.message);
    if (error.message === 'Bill not found') return res.status(404).json({ error: error.message });
    res.status(500).json({ error: 'Failed to fetch edit history' });
  }
};

// POST { items: [{ name, batchNumber }] } -> { mrps: [number|null] }: the MRP each batch had
// on an earlier bill, so the review screen can warn when it changes.
exports.getPreviousMrps = async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 500) : [];
    res.json({ mrps: await linePriceService.findPreviousMrps(req.params.userId, items) });
  } catch (error) {
    console.error('Error fetching previous MRPs:', error.message);
    res.status(500).json({ error: 'Failed to fetch previous MRPs' });
  }
};

// "Pichle 14 din: X% lines pass, Y% user ne theek ki."
exports.getPriceCheckReport = async (req, res) => {
  try {
    res.json({ report: await linePriceService.getReport(req.params.userId) });
  } catch (error) {
    console.error('Error building price check report:', error.message);
    res.status(500).json({ error: 'Report nahi ban payi' });
  }
};

// "X bills me details baaki" — every purchase bill missing invoice number/date (new
// needs_details imports and older bills), so they can all be filled in one place.
exports.getBillsNeedingDetails = async (req, res) => {
  try {
    const bills = await billDetailsService.listBillsNeedingDetails(req.params.userId);
    res.json({ count: bills.length, bills });
  } catch (error) {
    console.error('Error fetching bills needing details:', error.message);
    res.status(500).json({ error: 'Failed to fetch bills needing details' });
  }
};
