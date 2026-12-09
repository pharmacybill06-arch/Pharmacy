const express = require('express');
const router = express.Router();
const { protectRouter } = require('../middleware/auth');
protectRouter(router);
const ledgerController = require('../controllers/ledgerController');
const paymentAttachmentUpload = require('../config/paymentAttachmentUpload');
const paymentScanUpload = require('../config/paymentScanUpload');

// Screen A — distributor list with outstanding/overdue
router.get('/user/:userId/summary', ledgerController.getSummary);

// Home screen alert card
router.get('/user/:userId/overdue-alert', ledgerController.getOverdueAlert);

// Archived payments filter
router.get('/user/:userId/archived-payments', ledgerController.getArchivedPayments);

// Upload a payment attachment (screenshot or photographed receipt)
router.post('/user/:userId/upload-attachment', paymentAttachmentUpload.single('attachment'), ledgerController.uploadAttachment);

// Scan a UPI receipt screenshot (PhonePe / Google Pay / Paytm…) into a pre-filled payment draft.
// The image is read in memory only and never stored.
router.post('/user/:userId/scan-screenshot', paymentScanUpload.single('attachment'), ledgerController.scanPaymentScreenshot);

// Flow C — record a payment for a distributor
router.post('/user/:userId/distributor/:distributorId/payments', ledgerController.recordPayment);

// Screen B — distributor ledger detail
router.get('/distributor/:distributorId', ledgerController.getDistributorLedger);

// Flow C, step 5 — allocation targets
router.get('/distributor/:distributorId/allocation-targets', ledgerController.getAllocationTargets);

// FIFO preview (same rule the save uses)
router.get('/distributor/:distributorId/allocation-preview', ledgerController.previewAllocation);

// On-account (advance) money: ask, then adjust only on "Haan"
router.get('/bills/:billId/on-account-prompt', ledgerController.getOnAccountPrompt);
router.post('/bills/:billId/apply-on-account', ledgerController.applyOnAccount);

// Read-only report: allocations where bill date > payment date
router.get('/user/:userId/reports/bill-after-payment', ledgerController.getLateBillAllocations);

// Distributor opening balance
router.put('/distributor/:distributorId/opening-balance', ledgerController.updateOpeningBalance);

// Payment edit / archive / restore
router.put('/payments/:paymentId', ledgerController.updatePayment);
router.post('/payments/:paymentId/archive', ledgerController.archivePayment);
router.post('/payments/:paymentId/unarchive', ledgerController.unarchivePayment);

module.exports = router;
