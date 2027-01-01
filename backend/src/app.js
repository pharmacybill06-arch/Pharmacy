const express = require('express');
const cors = require('cors');
const path = require('path');
const { requireAuth, scopeRequest } = require('./middleware/auth');
const requireCronSecret = require('./middleware/cronSecret');

// Initialize Express app
const app = express();

// Middleware: Body parser
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Behind Render's proxy: lets req.ip be the real client IP (used by OTP rate limits).
app.set('trust proxy', 1);

// Middleware: CORS. Native mobile apps send no Origin header and are not affected; browsers
// may only call us from the web app's origins (CORS_ORIGINS, comma-separated).
const DEFAULT_DEV_ORIGINS = ['http://localhost:3000', 'http://localhost:8081', 'http://localhost:19006'];
function allowedOrigins() {
  const fromEnv = (process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);
  if (fromEnv.length) return fromEnv;
  return process.env.NODE_ENV === 'production' ? [] : DEFAULT_DEV_ORIGINS;
}
app.use(cors({
  origin(origin, cb) {
    if (!origin) return cb(null, true);
    return cb(null, allowedOrigins().includes(origin.replace(/\/$/, '')));
  },
  exposedHeaders: ['Content-Disposition'],
}));

// Uploaded files (bill photos, payment screenshots) need a login, and a file is only
// served to the shop whose userId is in its name (`<ts>-<userId>-<name>`). <img>/<a> can't
// send headers, so ?token= is accepted here (and only here). Files come from object
// storage (R2/S3) when configured, else (or for not-yet-migrated files) local disk.
const storageService = require('./services/storageService');
app.get('/uploads/:folder/:file', (req, res, next) => {
  req.allowQueryToken = true;
  next();
}, requireAuth, async (req, res, next) => {
  const { folder, file } = req.params;
  if (!storageService.FOLDERS.includes(folder) || file.includes('..') || file.includes('/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  const owner = file.split('-')[1];
  if (!req.authLegacy && owner !== req.userId) return res.status(404).json({ error: 'Not found' });
  try {
    const found = await storageService.get(`${folder}/${file}`);
    if (!found) return res.status(404).json({ error: 'Not found' });
    res.set('Cache-Control', 'private, max-age=3600');
    if (found.localPath) return res.sendFile(found.localPath);
    res.type(found.contentType || path.extname(file) || 'application/octet-stream');
    if (found.contentLength) res.set('Content-Length', String(found.contentLength));
    found.stream.on('error', next);
    return found.stream.pipe(res);
  } catch (err) {
    return next(err);
  }
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'Backend is running', timestamp: new Date() });
});

// Public / machine routes (no user token)
app.use('/api/auth', require('./routes/authRoutes')); // OTP endpoints public, rest gated inside
app.post('/api/reports/run-due', require('./controllers/monthlyReportController').runDue); // x-cron-secret
app.post('/api/patients/low-stock-alerts/run', requireCronSecret, require('./controllers/patientController').runLowStockAlerts);
app.get('/api/email-bills/cache-stats', requireCronSecret, require('./controllers/emailBillController').getCacheStats);
app.post('/api/email-bills/cleanup-cache', requireCronSecret, require('./controllers/emailBillController').cleanupCache);

// Everything else: valid token required, userId comes from the token.
app.use('/api', requireAuth, scopeRequest);

// API Routes
app.use('/api/users', require('./routes/userRoutes'));
app.use('/api/bills', require('./routes/billRoutes'));
app.use('/api/products', require('./routes/productRoutes'));
app.use('/api/invoices', require('./routes/invoiceRoutes'));
app.use('/api/distributors', require('./routes/distributorRoutes'));
app.use('/api/payments', require('./routes/paymentRoutes'));
app.use('/api/ledger', require('./routes/ledgerRoutes'));
app.use('/api/gstin', require('./routes/gstinRoutes'));
app.use('/api/ai', require('./routes/aiRoutes'));
app.use('/api/email-bills', require('./routes/emailBillRoutes'));
app.use('/api/expiry', require('./routes/expiryRoutes'));
app.use('/api/patients', require('./routes/patientRoutes'));
app.use('/api/sales', require('./routes/saleRoutes'));
app.use('/api/exports', require('./routes/exportRoutes'));
app.use('/api/purchase-returns', require('./routes/purchaseReturnRoutes'));
app.use('/api/branding', require('./routes/brandingRoutes'));
app.use('/api/reports', require('./routes/monthlyReportRoutes'));

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Error:', err.message);
  
  // Multer errors
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'File size too large' });
  }
  if (err.code === 'LIMIT_FILE_COUNT') {
    return res.status(400).json({ error: 'Too many files' });
  }
  if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Unexpected file upload' });
  }
  
  res.status(500).json({ error: 'Internal server error' });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

module.exports = app;
