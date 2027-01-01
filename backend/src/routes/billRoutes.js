const express = require('express');
const router = express.Router();
const { protectRouter } = require('../middleware/auth');
protectRouter(router);
const billController = require('../controllers/billController');
const nonGstBillController = require('../controllers/nonGstBillController');
const nonGstPhotoUpload = require('../config/nonGstPhotoUpload');

// ========== BINA GST BILL (amount only, no items/stock) ==========
// Registered before '/:billId' so "non-gst" is never read as a bill id.
router.get('/non-gst/reasons', nonGstBillController.reasons);
router.post('/user/:userId/non-gst', nonGstBillController.create);
router.patch('/non-gst/:billId', nonGstBillController.update);
router.post('/non-gst/:billId/archive', nonGstBillController.archive);
router.post('/non-gst/:billId/unarchive', nonGstBillController.unarchive);
router.post(
  '/user/:userId/non-gst/:billId/photo',
  (req, res, next) => nonGstPhotoUpload.single('photo')(req, res, (err) => (err ? res.status(400).json({ error: err.message }) : next())),
  nonGstBillController.photo
);

// Save parsed bill data from frontend (frontend does OCR + parsing)
router.post('/:userId/save', billController.uploadBill);

// ========== DRAFT ENDPOINTS ==========
// Save bill as draft (no product sync, status = 'draft')
router.post('/:userId/draft', billController.saveDraft);

// Get all drafts for a user
router.get('/user/:userId/drafts', billController.getUserDrafts);

// Convert draft to completed bill (triggers product sync)
router.post('/:billId/convert', billController.convertDraft);

// Bills missing invoice number/date ("Needs details") — home badge + fill-in list
router.get('/user/:userId/needs-details', billController.getBillsNeedingDetails);

// Price check on scanned bills: earlier MRP of a batch, and the 14 day report
router.post('/user/:userId/previous-mrps', billController.getPreviousMrps);
router.get('/user/:userId/price-check-report', billController.getPriceCheckReport);

// Get all bills for a user
router.get('/user/:userId', billController.getUserBills);

// Get single bill by ID
router.get('/:billId', billController.getBillById);

// Update bill metadata
router.put('/:billId', billController.updateBill);

// Delete bill
router.get('/:billId/delete-impact', billController.getBillDeleteImpact);
router.delete('/:billId', billController.deleteBill);

// Add item to bill
router.post('/:billId/items', billController.addBillItem);

// Get all items for a bill
router.get('/:billId/items', billController.getBillItems);

// Delete item from bill
router.delete('/items/:itemId', billController.deleteBillItem);

// ========== WHOLE-BILL EDIT (P5) ==========

// Edit bill header (invoiceNumber, invoiceDate, dueDate, distributorId) — audit-logged.
// Fast path for the most common edit: PATCH { invoiceDate: '...' }
router.patch('/:billId/header', billController.updateBillHeaderFields);

// Edit a line item (name, productId re-link, batchNumber, expiryDate, quantity, mrp,
// rate) — propagates to ProductBatch, audit-logged
router.patch('/items/:itemId', billController.updateBillItemFields);

// Before/after audit trail for a bill
router.get('/:billId/edit-history', billController.getBillEditHistory);

module.exports = router;
