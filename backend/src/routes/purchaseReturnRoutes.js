const express = require('express');
const router = express.Router();
const c = require('../controllers/purchaseReturnController');

router.get('/reasons', c.getReasons);
router.get('/user/:userId', c.list);
router.get('/user/:userId/returnable-batches', c.returnableBatches);
router.post('/user/:userId', c.create);
router.get('/user/:userId/:returnId', c.get);
router.post('/user/:userId/:returnId/credit', c.markCredited);
router.post('/user/:userId/:returnId/reject', c.markRejected);
router.delete('/user/:userId/:returnId', c.remove);

module.exports = router;
