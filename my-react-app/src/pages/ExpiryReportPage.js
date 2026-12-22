import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, ChevronDown, ChevronUp, CalendarClock } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { monthlyReportApi } from '../services/api';
import { EXPIRY_COLORS } from '../utils/expiryStatus';

/**
 * Monthly Expiry Report — web counterpart of mobile app/expiry-report.js.
 * Made on the 1st (08:00 IST) for the previous month. Counts, batches and qty only:
 * no rupee figures (rate data is not reliable yet). Excel is an optional download.
 */

const TEAL = 'var(--primary)';
const AMBER_DARK = '#9a5b05';
const AMBER_TINT = '#fef4e4';
const TEAL_TINT = 'var(--primary-light)';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortMonth = (key) => {
  const [y, m] = String(key).split('-');
  return `${MONTHS[Number(m) - 1] || m} ${y}`;
};
const ddmmyyyy = (key) => {
  if (!key) return '—';
  const [y, m, d] = String(key).split('-');
  return d ? `${d}-${m}-${y}` : key;
};
const qtyText = (r) => (r.qty == null ? `Qty nahi daali${r.billQty != null ? ` (bill ${r.billQty})` : ''}` : `${r.qty}${r.unit ? ` ${r.unit}` : ''}`);

function Section({ title, count, tone = 'teal', note, rows, rightLabel, right, defaultOpen = false, footer }) {
  const [open, setOpen] = useState(defaultOpen && count > 0);
  const { text: color, bg } = EXPIRY_COLORS[tone]
    || (tone === 'amber' ? { text: AMBER_DARK, bg: AMBER_TINT } : { text: TEAL, bg: TEAL_TINT });
  return (
    <div className="card" style={{ marginBottom: 10 }}>
      <button
        type="button"
        onClick={() => count > 0 && setOpen((v) => !v)}
        style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '12px 16px', background: 'none', border: 0, cursor: count > 0 ? 'pointer' : 'default', textAlign: 'left' }}
      >
        <span style={{ minWidth: 36, padding: '4px 8px', borderRadius: 10, background: bg, color, fontWeight: 800, textAlign: 'center' }}>{count}</span>
        <span style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, color: '#0f172a' }}>{title}</div>
          {note && <div style={{ fontSize: 12, color: '#64748b' }}>{note}</div>}
        </span>
        {count > 0 && (open ? <ChevronUp size={18} color="#64748b" /> : <ChevronDown size={18} color="#64748b" />)}
      </button>
      {open && (
        <div className="table-container">
          <table>
            <thead>
              <tr><th>Product</th><th>Batch</th><th>Qty</th><th>Distributor</th><th>{rightLabel}</th></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.billItemId || i}>
                  <td style={{ fontWeight: 600 }}>{r.product || '—'}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 13 }}>{r.batch || '—'}</td>
                  <td style={{ color: r.qty == null ? AMBER_DARK : undefined }}>{qtyText(r)}</td>
                  <td>{r.distributor || '—'}</td>
                  <td>{right(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {footer}
        </div>
      )}
    </div>
  );
}

export default function ExpiryReportPage() {
  const { user } = useAuth();
  const userId = user?.id;
  const [params, setParams] = useSearchParams();
  const [months, setMonths] = useState(null);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const month = params.get('month') || months?.[0]?.month || null;

  useEffect(() => {
    if (!userId) return;
    monthlyReportApi.list(userId)
      .then((res) => setMonths(res.reports || []))
      .catch((e) => { setMonths([]); toast.error(e.message); });
  }, [userId]);

  const load = useCallback(async () => {
    if (!userId || !month) return;
    setLoading(true);
    try {
      setReport((await monthlyReportApi.get(userId, month)).report);
    } catch (e) {
      setReport(null);
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [userId, month]);

  useEffect(() => { load(); }, [load]);

  const download = async () => {
    setDownloading(true);
    try {
      await monthlyReportApi.downloadExcel(userId, month);
    } catch (e) {
      toast.error(e.message || 'Download failed');
    } finally {
      setDownloading(false);
    }
  };

  if (months === null || loading) return <div className="loading-spinner"><div className="spinner" /></div>;

  if (months.length === 0) {
    return (
      <div>
        <h2 style={{ fontSize: 24, fontWeight: 700, marginBottom: 24 }}>Expiry Report</h2>
        <div className="card"><div className="empty-state">
          <CalendarClock size={44} style={{ color: TEAL }} />
          <h3>Abhi koi report nahi bani</h3>
          <p>Har mahine 1 tareekh subah 8 baje pichhle mahine ki expiry report yahan aayegi.</p>
        </div></div>
      </div>
    );
  }

  const s = report?.summary;
  const soon = report?.expiringSoon;
  const acts = report?.actionsLastMonth;
  const tile = (n, label, color, bg) => (
    <div className="stat-card" style={bg ? { background: bg } : undefined}>
      <div><div className="stat-card-label" style={bg ? { color } : undefined}>{label}</div><div className="stat-card-value" style={color ? { color } : undefined}>{n}</div></div>
    </div>
  );

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <h2 style={{ fontSize: 24, fontWeight: 700, margin: 0, flex: 1 }}>Expiry Report{report ? ` — ${report.monthLabel}` : ''}</h2>
        {months.length > 1 && (
          <select className="form-input" style={{ width: 140 }} value={month || ''} onChange={(e) => setParams({ month: e.target.value })}>
            {months.map((m) => <option key={m.month} value={m.month}>{shortMonth(m.month)}</option>)}
          </select>
        )}
        {report && (
          <button className="btn btn-secondary btn-sm" onClick={download} disabled={downloading}>
            <Download size={14} /> {downloading ? 'Downloading…' : 'Excel'}
          </button>
        )}
      </div>

      {!report ? (
        <div className="card"><div className="empty-state"><p>Report load nahi hui.</p></div></div>
      ) : (
        <>
          <p style={{ color: '#64748b', fontSize: 13, marginTop: -8, marginBottom: 16 }}>
            Bani {ddmmyyyy(report.asOf)} ko · aage ki ginti us din se
          </p>
          <div className="stats-grid" style={{ marginBottom: 20 }}>
            {tile(s.expiredCount, 'Pichhle mahine expire hue', EXPIRY_COLORS.expired.text, EXPIRY_COLORS.expired.bg)}
            {tile(s.expiringIn30, 'Agle 30 din mein', EXPIRY_COLORS.within30.text, EXPIRY_COLORS.within30.bg)}
            {tile(s.expiringIn31to60, '31-60 din', EXPIRY_COLORS.within90.accent)}
            {tile(s.expiringIn61to90, '61-90 din', EXPIRY_COLORS.within90.accent)}
            {tile(s.qtyMissingCount, 'Qty nahi daali')}
          </div>

          <h3 style={{ fontSize: 16, fontWeight: 800, margin: '16px 0 8px' }}>Pichhle mahine ({report.monthLabel})</h3>
          <Section title="Expire hue" count={s.expiredCount} tone="expired" defaultOpen
            note={s.expiredQtyUnknown ? `${s.expiredQtyUnknown} ki qty nahi daali thi` : null}
            rows={report.expiredLastMonth} rightLabel="Expiry" right={(r) => ddmmyyyy(r.expiry)} />
          <Section title="Sold" count={s.soldCount} rows={acts.sold} rightLabel="Date" right={(r) => ddmmyyyy(r.actionDate)} />
          <Section title="Returned (Purchase Return)" count={s.returnedCount} rows={acts.returned} rightLabel="Return"
            right={(r) => `${r.returnNumber || ''} · ${ddmmyyyy(r.actionDate)}`} />
          <Section title="Written off" count={s.writtenOffCount} rows={acts.writtenOff} rightLabel="Date" right={(r) => ddmmyyyy(r.actionDate)} />

          <h3 style={{ fontSize: 16, fontWeight: 800, margin: '16px 0 8px' }}>Aage expire hone wale</h3>
          <Section title="0-30 din" count={soon.d0_30.length} tone="within30" defaultOpen rows={soon.d0_30} rightLabel="Expiry"
            right={(r) => `${ddmmyyyy(r.expiry)} · ${r.daysLeft}d`} />
          <Section title="31-60 din" count={soon.d31_60.length} tone="within90" rows={soon.d31_60} rightLabel="Expiry"
            right={(r) => `${ddmmyyyy(r.expiry)} · ${r.daysLeft}d`} />
          <Section title="61-90 din" count={soon.d61_90.length} tone="within90" rows={soon.d61_90} rightLabel="Expiry"
            right={(r) => `${ddmmyyyy(r.expiry)} · ${r.daysLeft}d`} />

          <h3 style={{ fontSize: 16, fontWeight: 800, margin: '16px 0 8px' }}>Qty nahi daali</h3>
          <Section title="90 din wale batches jinki qty nahi daali" count={s.qtyMissingCount} tone="amber"
            note={s.qtyMissingCount ? 'Expiry page par qty daalo, tabhi agli report sahi banegi' : null}
            rows={report.qtyMissing} rightLabel="Expiry" right={(r) => ddmmyyyy(r.expiry)}
            footer={<div style={{ padding: 12, textAlign: 'center' }}><Link to="/expiry" style={{ color: TEAL, fontWeight: 700 }}>Qty daalo →</Link></div>} />
        </>
      )}
    </div>
  );
}
