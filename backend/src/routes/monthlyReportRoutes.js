const express = require('express');
const router = express.Router();
const { protectRouter } = require('../middleware/auth');
protectRouter(router);
const c = require('../controllers/monthlyReportController');

router.post('/run-due', c.runDue);
router.get('/user/:userId/monthly', c.list);
router.get('/user/:userId/monthly/:month', c.get);
router.get('/user/:userId/monthly/:month/excel', c.excel);

module.exports = router;
