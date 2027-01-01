const prisma = require('../models/prisma');
const monthlyReportService = require('../services/monthlyReportService');

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// GET /api/reports/user/:userId/monthly — list, newest first (no item lists)
exports.list = async (req, res) => {
  try {
    const { userId } = req.params;
    const reports = await prisma.monthlyReport.findMany({
      where: { userId, type: monthlyReportService.REPORT_TYPE },
      orderBy: { month: 'desc' },
      take: 24,
      select: { id: true, month: true, expiredCount: true, expiringIn30Count: true, generatedAt: true },
    });
    res.json({ success: true, reports });
  } catch (err) {
    console.error('[MonthlyReport] list error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

async function findReport(req, res) {
  const { userId, month } = req.params;
  if (!MONTH_RE.test(month)) {
    res.status(400).json({ success: false, error: 'month must be YYYY-MM' });
    return null;
  }
  const report = await prisma.monthlyReport.findUnique({ where: { userId_month: { userId, month } } });
  if (!report) {
    res.status(404).json({ success: false, code: 'NOT_FOUND', error: 'Is mahine ki report nahi bani' });
    return null;
  }
  return report;
}

// GET /api/reports/user/:userId/monthly/:month
exports.get = async (req, res) => {
  try {
    const report = await findReport(req, res);
    if (!report) return;
    res.json({
      success: true,
      report: { id: report.id, month: report.month, generatedAt: report.generatedAt, ...report.data },
    });
  } catch (err) {
    console.error('[MonthlyReport] get error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

// GET /api/reports/user/:userId/monthly/:month/excel — optional download
exports.excel = async (req, res) => {
  try {
    const report = await findReport(req, res);
    if (!report) return;
    const buffer = await monthlyReportService.buildExcel(report, await require('../services/brandingService').getBranding(report.userId));
    const fileName = `Setu_Expiry_Report_${report.month}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-Export-File-Name', fileName);
    res.setHeader('Access-Control-Expose-Headers', 'X-Export-File-Name, Content-Disposition');
    res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('[MonthlyReport] excel error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

// POST /api/reports/run-due — for an external scheduler that wakes a sleeping instance.
// Needs header x-cron-secret = CRON_SECRET. Disabled when CRON_SECRET is not set.
exports.runDue = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ success: false, error: 'CRON_SECRET not configured' });
  if (req.get('x-cron-secret') !== secret) return res.status(401).json({ success: false, error: 'Unauthorized' });
  try {
    const result = await monthlyReportService.runDueReports({ source: 'run-due' });
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[MonthlyReport] run-due error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};
