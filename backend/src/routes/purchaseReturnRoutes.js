const express = require('express');
const router = express.Router();
const { protectRouter } = require('../middleware/auth');
protectRouter(router);
const c = require('../controllers/purchaseReturnController');

router.get('/reasons', c.getReasons);
router.get('/user/:userId', c.list);
router.get('/user/:userId/returnable-batches', c.returnableBatches);
router.post('/user/:userId', c.create);
// Credit notes (declared before /:returnId so "credit-notes" isn't read as a return id)
router.post('/user/:userId/credit-notes', c.createCreditNote);
router.get('/user/:userId/credit-notes/:creditNoteId', c.getCreditNote);
router.delete('/user/:userId/credit-notes/:creditNoteId', c.deleteCreditNote);
router.get('/user/:userId/:returnId', c.get);
router.get('/user/:userId/:returnId/pdf', c.pdf);
router.post('/user/:userId/:returnId/credit', c.markCredited);
router.post('/user/:userId/:returnId/reject', c.markRejected);
router.delete('/user/:userId/:returnId', c.remove);

module.exports = router;
