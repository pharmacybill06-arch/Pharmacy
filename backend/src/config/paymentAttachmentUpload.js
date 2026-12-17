const multer = require('multer');

// Ledger payment attachments: UPI screenshots, photographed receipts/cheques/credit notes.
// Held in memory, then saved by storageService.saveUpload('payments', ...) to permanent
// storage (R2/S3). Nothing is written to Render's disk.
const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPEG, PNG, and WebP images are allowed'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB — client compresses before upload
    files: 1,
  },
});

module.exports = upload;
