import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { billApi } from '../services/api';
import { PRICE_REASONS } from '../constants/priceReasons';

/**
 * How well the AI reads bill prices, over the last 14 days. Web counterpart of mobile
 * app/price-report.js. The prices are only measured for now: no other page uses them.
 */
export default function PriceReportPage() {
  const { user } = useAuth();
  const userId = user?.id;
  const [report, setReport] = useState(null);

  useEffect(() => {
    if (!userId) return;
    billApi.getPriceCheckReport(userId)
      .then((res) => setReport(res.report))
      .catch((err) => toast.error(err.message || 'Report load nahi hui'));
  }, [userId]);

  if (!report) return <div className="spinner" />;
  const rows = [
    ['Check pass hua', report.pass, report.passPercent, '#047857'],
    ['User ne theek kiya', report.fixed, report.fixedPercent, '#1D4ED8'],
    ['Fail, theek nahi kiya', report.fail, report.failPercent, '#92400E'],
  ];

  return (
    <div style={{ maxWidth: 600 }}>
      <h2 style={{ fontSize: 24, fontWeight: 700, marginBottom: 16 }}>Bill Price Report</h2>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-body">
          <p style={{ fontSize: 18, fontWeight: 700 }}>{report.summary}</p>
          {report.total > 0 && <p style={{ color: '#475569' }}>{report.bills} bill, {report.total} lines AI ne padhi</p>}
        </div>
      </div>
      {report.total > 0 && (
        <div className="card table-container" style={{ marginBottom: 16 }}>
          <table>
            <thead><tr><th>Result</th><th>Lines</th><th>%</th></tr></thead>
            <tbody>
              {rows.map(([label, count, percent, color]) => (
                <tr key={label}><td>{label}</td><td>{count}</td><td style={{ color, fontWeight: 700 }}>{percent}%</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {report.missedByCheck > 0 && (
        <p style={{ color: '#475569', marginBottom: 16 }}>
          {report.missedByCheck} line me check pass tha, phir bhi user ne number badla. Ye galti hisaab se nahi pakdi jaati, jaise galat MRP.
        </p>
      )}
      {report.reasons.length > 0 && (
        <div className="card table-container" style={{ marginBottom: 16 }}>
          <table>
            <thead><tr><th>Kya match nahi hua</th><th>Lines</th></tr></thead>
            <tbody>
              {report.reasons.map((r) => <tr key={r.code}><td>{PRICE_REASONS[r.code] || r.code}</td><td>{r.count}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
      <p style={{ color: '#475569', fontSize: 13 }}>
        Ye prices abhi kisi aur page me use nahi ho rahe. Chalu karne ka faisla is report ko dekh ke hoga.
      </p>
    </div>
  );
}
