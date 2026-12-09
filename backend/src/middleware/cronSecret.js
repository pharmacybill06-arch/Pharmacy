/** Machine-only endpoints (cron jobs, ops): header x-cron-secret must equal CRON_SECRET. */
module.exports = function requireCronSecret(req, res, next) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ success: false, error: 'CRON_SECRET not configured' });
  if (req.get('x-cron-secret') !== secret) return res.status(401).json({ success: false, error: 'Unauthorized' });
  return next();
};
