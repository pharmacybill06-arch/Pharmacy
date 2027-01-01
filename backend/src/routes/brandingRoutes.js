const express = require('express');
const multer = require('multer');
const router = express.Router();
const { protectRouter } = require('../middleware/auth');
const brandingService = require('../services/brandingService');

// /api/branding — the shop's own name, logo and colour. :userId must be the caller's own.
protectRouter(router);

// One login per shop today. When staff logins arrive, PUT and POST below are owner-only.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: brandingService.MAX_LOGO_BYTES, files: 1 },
}).single('logo');

function send(res, err) {
  if (err.status) return res.status(err.status).json({ success: false, error: err.message, field: err.field });
  console.error('[Branding]', err.message);
  return res.status(500).json({ success: false, error: 'Abhi save nahi hua. Dobara try karein.' });
}

// ?at=<ISO date>: the branding in use at that time (for printing an old bill again)
router.get('/user/:userId', async (req, res) => {
  try {
    res.json({ success: true, branding: await brandingService.brandingAt(req.params.userId, req.query.at) });
  } catch (err) {
    send(res, err);
  }
});

router.put('/user/:userId', async (req, res) => {
  try {
    res.json({ success: true, branding: await brandingService.updateBranding(req.params.userId, req.body) });
  } catch (err) {
    send(res, err);
  }
});

router.post('/user/:userId/logo', (req, res) => {
  upload(req, res, async (uploadErr) => {
    if (uploadErr) {
      const big = uploadErr.code === 'LIMIT_FILE_SIZE';
      return res.status(400).json({ success: false, error: big ? 'Photo 2 MB se badi hai' : 'Photo upload nahi hui', field: 'logo' });
    }
    try {
      const { x, y, size } = req.body || {};
      const crop = size === undefined ? null : { x, y, size };
      return res.json({ success: true, ...(await brandingService.saveLogo(req.params.userId, req.file, crop)) });
    } catch (err) {
      return send(res, err);
    }
  });
});

module.exports = router;
