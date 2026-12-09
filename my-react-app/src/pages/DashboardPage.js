import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { billApi, productApi, ledgerApi, expiryApi } from '../services/api';
import { formatDDMMYYYYOr } from '../utils/dateFormat';
import { formatINRShort } from '../utils/money';
import {
  Package, Truck, ScanLine, ShoppingCart, ChevronRight, CalendarClock, Clock, AlertTriangle,
  ClipboardList, Download, Wallet, IndianRupee, HeartPulse, Undo2, FileEdit,
} from 'lucide-react';

// Setu brand
const TEAL = '#0F6E56';
const TEAL_TINT = '#e7f3ef';
const AMBER = '#EF9F27';
const AMBER_DARK = '#9a5b05';
const AMBER_TINT = '#fef4e4';
const RED = '#c2410c';

const NEEDS_ATTENTION_LIMIT = 5;

/** Same four tiles as the mobile home screen. Everything else lives under More. */
const MAIN_TILES = [
  { to: '/scan', Icon: ScanLine, title: 'Scan Bill' },
  { to: '/sales/new', Icon: ShoppingCart, title: 'Quick Sell' },
  { to: '/products', Icon: Package, title: 'Products' },
  { to: '/distributors', Icon: Truck, title: 'Distributors' },
];

const MORE_TILES = [
  { to: '/ledger', Icon: Wallet, title: 'Khata' },
  { to: '/payments', Icon: IndianRupee, title: 'UPI' },
  { to: '/patients', Icon: HeartPulse, title: 'Refills' },
  { to: '/exports', Icon: Download, title: 'Export' },
  { to: '/sales', Icon: ClipboardList, title: 'Daily Sales' },
  { to: '/purchase-returns', Icon: Undo2, title: 'Returns' },
  { to: '/expiry-report', Icon: CalendarClock, title: 'Expiry Report' },
];

function urgency(days) {
  if (days == null) return { color: '#64748b', bg: '#f1f5f9', label: 'No date' };
  if (days <= 0) return { color: RED, bg: '#fff1eb', label: 'Expires today' };
  if (days <= 30) return { color: RED, bg: '#fff1eb', label: `${days}d left` };
  if (days <= 60) return { color: AMBER_DARK, bg: AMBER_TINT, label: `${days}d left` };
  return { color: TEAL, bg: TEAL_TINT, label: `${days}d left` };
}

/** Same prefill as the Expiry page's Return button (and mobile buildReturnParams). */
function returnLink(item) {
  const q = new URLSearchParams({ reason: item.suggestedReturnReason || 'NEAR_EXPIRY', billItemId: item.id });
  if (item.distributorId) q.set('distributorId', item.distributorId);
  if (item.productId) q.set('productId', item.productId);
  if (item.batchId) q.set('batchId', item.batchId);
  if (item.remainingQty != null) q.set('qtyBase', String(item.remainingQty * (item.packSize || 1)));
  return `/purchase-returns/new?${q.toString()}`;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [recentBills, setRecentBills] = useState([]);
  const [lowStock, setLowStock] = useState([]);
  const [overdue, setOverdue] = useState(null);
  const [needsDetailsCount, setNeedsDetailsCount] = useState(0);
  const [expiry, setExpiry] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    try {
      billApi.getBillsNeedingDetails(user.id).then((r) => setNeedsDetailsCount(r.count || 0)).catch(() => {});
      const [billsRes, productsRes, overdueRes, windowRes] = await Promise.all([
        billApi.getUserBills(user.id).catch(() => ({ bills: [] })),
        productApi.getAllProducts(user.id).catch(() => ({ products: [], total: 0 })),
        ledgerApi.getOverdueAlert(user.id).catch(() => null),
        expiryApi.getWindow(user.id, 90).catch(() => null),
      ]);
      setOverdue(overdueRes);
      setExpiry(windowRes);

      const bills = billsRes.bills || [];
      const products = productsRes.products || [];
      setRecentBills(bills.slice(0, 5));
      setLowStock(products.filter(p => p.stock !== null && p.minStock !== null && p.stock <= p.minStock).slice(0, 5));
    } catch (err) {
      console.error('Dashboard load error:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    loadDashboard();
  }, [loadDashboard, user?.id]);

  if (loading) {
    return <div className="loading-spinner"><div className="spinner" /></div>;
  }

  const expiryItems = expiry?.items || [];
  // Counts only: no ₹ for expiry. Bill rate data is not reliable enough to show an amount.
  const expiringIn30 = expiryItems.filter((i) => i.daysUntilExpiry <= 30).length;
  const topItems = expiryItems.slice(0, NEEDS_ATTENTION_LIMIT);
  const totalOverdue = overdue?.totalOverdue || 0;

  const alertRow = { display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px', textDecoration: 'none', color: 'inherit', flex: '1 1 280px' };
  const alertIcon = (bg, color) => ({ width: 40, height: 40, borderRadius: 12, display: 'grid', placeItems: 'center', background: bg, color, flexShrink: 0 });
  const sectionTitle = { fontSize: 17, fontWeight: 700, color: '#0f172a' };

  return (
    <div>
      <div style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: 24, fontWeight: 700 }}>Welcome, {user?.name || 'User'}!</h2>
        <p style={{ color: '#6b7280', fontSize: 14 }}>{user?.shopName || 'Pharmacy'}</p>
      </div>

      {/* Alert card: batches expiring in 90 days (count) + money owed past due (from the ledger) */}
      <div style={{ display: 'flex', flexWrap: 'wrap', background: '#fff', border: '1px solid #f3ddb8', borderLeft: `4px solid ${AMBER}`, borderRadius: 14, marginBottom: 12 }}>
        <Link to="/expiry" style={alertRow}>
          <span style={alertIcon(AMBER_TINT, AMBER)}><CalendarClock size={20} /></span>
          <span style={{ flex: 1 }}>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{expiry ? `${expiryItems.length} batch` : '—'}</div>
            <div style={{ fontSize: 13, color: '#64748b' }}>90 din mein expire · {expiringIn30} agle 30 din mein</div>
          </span>
          <ChevronRight size={18} color="#94a3b8" />
        </Link>
        <Link to="/ledger" style={{ ...alertRow, borderLeft: '1px solid #f1f5f9' }}>
          <span style={alertIcon('#fff1eb', RED)}><Wallet size={20} /></span>
          <span style={{ flex: 1 }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: totalOverdue > 0 ? RED : undefined }}>{overdue ? formatINRShort(totalOverdue) : '—'}</div>
            <div style={{ fontSize: 13, color: '#64748b' }}>
              distributors ka overdue
              {overdue?.distributorsWithOverdue ? ` (${overdue.distributorsWithOverdue})` : ''}
              {overdue?.totalOutstanding > 0 ? ` · kul baaki ${formatINRShort(overdue.totalOutstanding)}` : ''}
            </div>
          </span>
          <ChevronRight size={18} color="#94a3b8" />
        </Link>
      </div>

      {needsDetailsCount > 0 && (
        <Link to="/bills/needs-details" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', marginBottom: 12, borderRadius: 10, background: AMBER_TINT, color: AMBER_DARK, textDecoration: 'none', fontWeight: 700 }}>
          <FileEdit size={18} />
          <span style={{ flex: 1 }}>{needsDetailsCount} bill{needsDetailsCount !== 1 ? 's' : ''} me details baaki</span>
          <ChevronRight size={18} />
        </Link>
      )}

      {/* Main tiles */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginTop: 4, marginBottom: 24 }}>
        {MAIN_TILES.map(({ to, Icon, title }) => (
          <Link key={to} to={to} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 14px', background: '#fff', border: '1px solid #e6eeeb', borderRadius: 14, textDecoration: 'none', color: '#0f172a', fontWeight: 700, fontSize: 15 }}>
            <span style={{ width: 42, height: 42, borderRadius: 12, display: 'grid', placeItems: 'center', background: TEAL, color: '#fff', flexShrink: 0 }}><Icon size={22} /></span>
            {title}
          </Link>
        ))}
      </div>

      {/* Needs Attention — top 5 batches expiring within 90 days, soonest first */}
      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-header">
          <h3 style={sectionTitle}>Needs Attention</h3>
          {expiryItems.length > 0 && (
            <Link to="/expiry" style={{ fontWeight: 700, color: TEAL, fontSize: 14 }}>View all ({expiryItems.length})</Link>
          )}
        </div>
        <div className="card-body" style={{ padding: 0 }}>
          {!expiry ? (
            <div className="empty-state" style={{ padding: 24 }}><p>Expiry data load nahi hua.</p></div>
          ) : topItems.length === 0 ? (
            <div className="empty-state" style={{ padding: 24 }}><p>90 din mein kuch expire nahi ho raha.</p></div>
          ) : (
            <table>
              <thead>
                <tr><th>Item</th><th>Expiry</th><th>Qty</th><th>Distributor</th><th></th></tr>
              </thead>
              <tbody>
                {topItems.map((item) => {
                  const u = urgency(item.daysUntilExpiry);
                  return (
                    <tr key={item.id}>
                      <td style={{ fontWeight: 600 }}>{item.name}<div style={{ fontSize: 12, color: '#64748b', fontWeight: 400 }}>Batch {item.batchNumber || 'N/A'}</div></td>
                      <td>
                        {item.expiryDate}{' '}
                        <span style={{ display: 'inline-block', marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 700, background: u.bg, color: u.color }}>{u.label}</span>
                      </td>
                      <td>{item.remainingQty != null ? item.remainingQty : item.quantity}</td>
                      <td>{item.distributor || '—'}</td>
                      <td><Link to={returnLink(item)} className="btn btn-ghost btn-sm" style={{ color: TEAL }}><Undo2 size={14} /> Return</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* More */}
      <h3 style={{ ...sectionTitle, marginBottom: 12 }}>More</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 10, marginBottom: 24 }}>
        {MORE_TILES.map(({ to, Icon, title }) => (
          <Link key={to} to={to} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '14px 8px', background: '#fff', border: '1px solid #eef2f1', borderRadius: 12, textDecoration: 'none', color: '#334155', fontWeight: 700, fontSize: 13 }}>
            <Icon size={20} color={TEAL} />
            {title}
          </Link>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
        {/* Recent Bills */}
        <div className="card">
          <div className="card-header">
            <h3><Clock size={16} style={{ marginRight: 8 }} /> Recent Bills</h3>
            <Link to="/bills" className="btn btn-ghost btn-sm">View All</Link>
          </div>
          <div className="card-body" style={{ padding: 0 }}>
            {recentBills.length === 0 ? (
              <div className="empty-state" style={{ padding: 32 }}>
                <p>No bills yet. Scan your first bill!</p>
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Invoice #</th>
                    <th>Distributor</th>
                    <th>Amount</th>
                    <th>Invoice Date</th>
                  </tr>
                </thead>
                <tbody>
                  {recentBills.map(bill => (
                    <tr key={bill.id}>
                      <td>
                        <Link to={`/bills/${bill.id}`}>{bill.invoiceNumber || 'N/A'}</Link>
                      </td>
                      <td>{bill.distributor?.name || bill.pharmacyName || '-'}</td>
                      <td>₹{(bill.grandTotal || 0).toFixed(2)}</td>
                      <td>{formatDDMMYYYYOr(bill.invoiceDate, '-')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Low Stock Alerts */}
        <div className="card">
          <div className="card-header">
            <h3><AlertTriangle size={16} style={{ marginRight: 8 }} /> Low Stock Alerts</h3>
            <Link to="/inventory" className="btn btn-ghost btn-sm">View All</Link>
          </div>
          <div className="card-body" style={{ padding: 0 }}>
            {lowStock.length === 0 ? (
              <div className="empty-state" style={{ padding: 32 }}>
                <p>No low stock items</p>
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Stock</th>
                    <th>Min Stock</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {lowStock.map(p => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td>{p.stock}</td>
                      <td>{p.minStock}</td>
                      <td>
                        <span className={`badge ${p.stock === 0 ? 'badge-danger' : 'badge-warning'}`}>
                          {p.stock === 0 ? 'Out of Stock' : 'Low Stock'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
