const cron = require('node-cron');
const monthlyReportService = require('../services/monthlyReportService');

// 1st of every month, 08:00 India time. Explicit timezone: Render containers run on UTC.
const SCHEDULE = process.env.MONTHLY_REPORT_CRON || '0 8 1 * *';
const TIMEZONE = process.env.MONTHLY_REPORT_TZ || 'Asia/Kolkata';

async function run(source) {
  try {
    return await monthlyReportService.runDueReports({ source });
  } catch (error) {
    console.error(`[MonthlyReportJob] ${source} failed:`, error.message);
    return null;
  }
}

function start() {
  cron.schedule(SCHEDULE, () => run('cron'), { timezone: TIMEZONE });
  console.log(`[MonthlyReportJob] Scheduled with cron pattern "${SCHEDULE}" (${TIMEZONE})`);

  // Missed-report check: a sleeping/redeploying instance misses the cron tick, so every
  // start generates whatever report is already due and missing. Idempotent (userId+month unique).
  setTimeout(() => run('startup'), 5_000);
}

module.exports = { start, run };
