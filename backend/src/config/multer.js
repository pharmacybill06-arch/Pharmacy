const multer = require('multer');

// Bill scans are kept in memory: the AI reader gets the bytes directly, and the photo
// is then saved to permanent storage (services/storageService) — never to Render's disk,
// which is wiped on every deploy.
const storage = multer.memoryStorage();

// File filter for bill uploads (images, PDF, CSV, Excel)
const fileFilter = (req, file, cb) => {
  const allowedMimes = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'text/csv',
    'text/comma-separated-values',
    'application/csv',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/wps-office.xlsx',
  ];
  
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPEG, PNG, WebP, PDF, CSV, and Excel files are allowed'), false);
  }
};

// Multer configuration
const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB limit
    files: 1 // Only single file per upload for now
  }
});

module.exports = upload;
