const multer = require('multer');

// Photo of a Bina GST bill (optional). Kept in memory; nonGstBillService.saveNonGstPhoto
// stores it (permanent storage when storageService is present, else uploads/bills with the
// same <ts>-<userId>-<name> naming, so GET /uploads/bills/... applies the owner check).
const fileFilter = (req, file, cb) => {
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (allowed.includes(file.mimetype)) cb(null, true);
  else cb(new Error('Sirf JPEG, PNG, WebP ya PDF'), false);
};

module.exports = multer({ storage: multer.memoryStorage(), fileFilter, limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
