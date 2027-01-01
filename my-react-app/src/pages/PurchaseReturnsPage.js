import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus, X, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { purchaseReturnApi } from '../services/api';
import { formatDDMMYYYY, formatDDMMYYYYOr, ddmmyyyyToIso } from '../utils/dateFormat';
import { RETURN_STATUS, reasonLabel, formatQty, rupees } from '../utils/purchaseReturn';

const BADGE = { warning: 'badge-warning', success: 'badge-success', danger: 'badge-danger' };

/**
 * Purchase Returns list (/purchase-returns[?distributorId=]) and one return
 * (/purchase-returns/:returnId) with Mark as Credited / Reject / Delete.
 * Web counterpart of mobile app/purchase-returns.js.
 */
export default function PurchaseReturnsPage() {
  const { returnId } = useParams();
  return returnId ? <ReturnDetail returnId={returnId} /> : <ReturnList />;
}

function ReturnList() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const distributorId = params.get('distributorId') || undefined;
  const [status, setStatus] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      setData(await purchaseReturnApi.list(user.id, { distributorId, status: status || undefined }));
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [user?.id, distributorId, status]);

  useEffect(() => { load(); }, [load]);
  const returns = data?.returns || [];

  return (
    <div>
      <div className="page-header">
        <h2>Purchase Returns</h2>
        <Link to={`/purchase-returns/new${distributorId ? `?distributorId=${distributorId}` : ''}`} className="btn btn-primary"><Plus size={14} /> Return goods</Link>
      </div>

      {data?.totals && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
          <div className="card"><div className="card-body"><div className="stat-card-label">Credit pending</div><div className="stat-card-value" style={{ color: '#b45309' }}>{data.totals.pendingCount} return{data.totals.pendingCount === 1 ? '' : 's'}</div></div></div>
          <div className="card"><div className="card-body"><div className="stat-card-label">Credit mil gaya</div><div className="stat-card-value" style={{ color: '#047857' }}>{rupees(data.totals.credited)}</div></div></div>
        </div>
      )}

      <div className="card">
        <div className="card-header" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {['', 'PENDING', 'CREDITED', 'REJECTED'].map((s) => (
            <button key={s || 'all'} className={`btn btn-sm ${status === s ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setStatus(s)}>
              {s ? RETURN_STATUS[s].label : 'All'}
            </button>
          ))}
        </div>
        {loading && !data ? (
          <div className="card-body">Loading…</div>
        ) : returns.length === 0 ? (
          <div className="empty-state"><Undo2 size={32} /><h3>Koi return nahi hai</h3></div>
        ) : (
          <div className="table-container">
            <table>
              <thead><tr><th>Return</th><th>Distributor</th><th>Date</th><th>Reason</th><th style={{ textAlign: 'right' }}>Credited</th><th>Status</th></tr></thead>
              <tbody>
                {returns.map((r) => (
                  <tr key={r.id}>
                    <td><Link to={`/purchase-returns/${r.id}`}>{r.returnNumber}</Link></td>
                    <td>{r.distributor?.name}</td>
                    <td>{formatDDMMYYYYOr(r.returnDate)}</td>
                    <td>{reasonLabel(r.reason)}</td>
                    <td style={{ textAlign: 'right' }}>{r.status === 'CREDITED' ? `${rupees(r.creditedAmount)}${r.creditNote?.returns?.length > 1 ? ` (${r.creditNote.returns.length} returns)` : ''}` : '—'}</td>
                    <td><span className={`badge ${BADGE[RETURN_STATUS[r.status]?.variant] || ''}`}>{RETURN_STATUS[r.status]?.label || r.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function ReturnDetail({ returnId }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [ret, setRet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [creditOpen, setCreditOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) return;
    try {
      setRet((await purchaseReturnApi.get(user.id, returnId)).purchaseReturn);
    } catch (e) {
      toast.error(e.message);
    }
  }, [user?.id, returnId]);

  useEffect(() => { load(); }, [load]);

  const act = async (fn, okMsg) => {
    setBusy(true);
    try {
      const res = await fn();
      if (res?.purchaseReturn) setRet(res.purchaseReturn);
      toast.success(okMsg);
      return true;
    } catch (e) {
      toast.error(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = async () => {
    setBusy(true);
    try {
      await purchaseReturnApi.downloadPdf(user.id, ret.id);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const undoCredit = async () => {
    const who = ret.creditNote.returns?.length > 1 ? `${ret.creditNote.returns.map((r) => r.returnNumber).join(', ')} sab` : 'ye return';
    if (!window.confirm(`Ledger se ${rupees(ret.creditNote.creditedAmount)} ka credit hat jaayega aur ${who} wapas Pending ho jaayega. Stock nahi badlega.`)) return;
    const ok = await act(() => purchaseReturnApi.deleteCreditNote(user.id, ret.creditNote.id), 'Credit note hata diya. Return wapas Pending hai.');
    if (ok) load();
  };

  const remove = async () => {
    const msg =
      ret.status === 'CREDITED' ? 'Return delete karein? Stock wapas aa jaayega aur ledger se credit hat jaayega.'
        : ret.status === 'REJECTED' ? 'Return delete karein? Stock nahi badlega.'
          : 'Return delete karein? Stock wapas batch me aa jaayega.';
    if (!window.confirm(msg)) return;
    const ok = await act(() => purchaseReturnApi.remove(user.id, ret.id), 'Return delete ho gaya');
    if (ok) navigate('/purchase-returns');
  };

  if (!ret) return <div className="card"><div className="card-body">Loading…</div></div>;
  const st = RETURN_STATUS[ret.status] || {};

  return (
    <div>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn btn-ghost btn-icon" onClick={() => navigate('/purchase-returns')}><ArrowLeft size={18} /></button>
          <h2>{ret.returnNumber}</h2>
          <span className={`badge ${BADGE[st.variant] || ''}`}>{st.label || ret.status}</span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {ret.status === 'PENDING' && <button className="btn btn-primary" disabled={busy} onClick={() => setCreditOpen(true)}>Mark as Credited</button>}
          {ret.status === 'PENDING' && <button className="btn btn-secondary" disabled={busy} onClick={() => setRejectOpen(true)}>Reject</button>}
          {ret.status === 'CREDITED' && ret.creditNote && <button className="btn btn-secondary" disabled={busy} onClick={undoCredit}>Credit note hatao</button>}
          <button className="btn btn-secondary" disabled={busy} onClick={downloadPdf}>Download PDF</button>
          <button className="btn btn-ghost" style={{ color: '#dc2626' }} disabled={busy} onClick={remove}>Delete</button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-body">
          <div style={{ fontWeight: 600 }}><Link to={`/distributors/${ret.distributorId}`}>{ret.distributor?.name}</Link></div>
          <div style={{ fontSize: 13, color: '#6b7280' }}>{formatDDMMYYYYOr(ret.returnDate)} · {reasonLabel(ret.reason)}</div>
          {ret.status === 'CREDITED' && ret.creditNote && (
            <div style={{ marginTop: 8 }}>
              <div style={{ color: '#047857' }}>Credited <b>{rupees(ret.creditNote.creditedAmount)}</b> on {formatDDMMYYYYOr(ret.creditNote.creditDate)}</div>
              <div style={{ fontSize: 13, color: '#6b7280' }}>
                Credit note {ret.creditNote.creditNoteNumber || '(no number)'}
                {ret.creditNote.returns?.length > 1 ? ` · covers ${ret.creditNote.returns.map((r) => r.returnNumber).join(', ')}` : ''}
              </div>
            </div>
          )}
          {ret.note && <div style={{ fontSize: 13, color: '#6b7280', marginTop: 4 }}>Note: {ret.note}</div>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-header"><h3>Items</h3></div>
        <div className="table-container">
          <table>
            <thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th>Qty</th></tr></thead>
            <tbody>
              {ret.items.map((it) => (
                <tr key={it.id}>
                  <td>{it.product?.name}</td>
                  <td style={{ fontFamily: 'monospace' }}>{it.batch?.batchNumber}</td>
                  <td>{formatDDMMYYYYOr(it.batch?.expiryDate)}</td>
                  <td>{it.qtyLabel || formatQty(it.qtyBase, it.product)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {ret.creditNote?.payment && (
        <div className="card">
          <div className="card-header"><h3>Ledger me adjust hua</h3></div>
          <div className="card-body">
            {(ret.creditNote.payment.allocations || []).map((a, i) => (
              <div key={i}>
                {a.allocationType === 'bill' ? `Bill ${a.bill?.invoiceNumber || ''}` : a.allocationType === 'opening_balance' ? 'Opening balance' : 'On account (advance)'}: {rupees(a.allocatedAmount)}
              </div>
            ))}
            <Link to={`/ledger/${ret.distributorId}`} style={{ fontSize: 13 }}>Ledger dekhein</Link>
          </div>
        </div>
      )}

      {creditOpen && (
        <CreditModal
          busy={busy}
          onClose={() => setCreditOpen(false)}
          onSubmit={async (data) => {
            const ok = await act(() => purchaseReturnApi.markCredited(user.id, ret.id, data), 'Credited. Ledger me credit line ban gayi.');
            if (ok) setCreditOpen(false);
          }}
        />
      )}
      {rejectOpen && (
        <RejectModal
          busy={busy}
          onClose={() => setRejectOpen(false)}
          onSubmit={async (restock) => {
            const ok = await act(() => purchaseReturnApi.markRejected(user.id, ret.id, { restock }), restock ? 'Rejected. Stock wapas aa gaya.' : 'Rejected.');
            if (ok) setRejectOpen(false);
          }}
        />
      )}
    </div>
  );
}

function CreditModal({ busy, onClose, onSubmit }) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(formatDDMMYYYY(new Date()));
  const [ref, setRef] = useState('');
  const [err, setErr] = useState(null);

  const submit = (e) => {
    e.preventDefault();
    const n = parseFloat(amount);
    if (!(n > 0)) return setErr('Actual credit amount daalein');
    const iso = ddmmyyyyToIso(date);
    if (!iso) return setErr('Date DD-MM-YYYY me daalein');
    return onSubmit({ creditedAmount: n, creditDate: iso, creditNoteNumber: ref.trim() || undefined });
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-header"><h3>Mark as Credited</h3><button type="button" className="btn btn-ghost btn-icon" onClick={onClose}><X size={16} /></button></div>
        <div className="modal-body">
          <p style={{ fontSize: 13, color: '#6b7280', marginBottom: 12 }}>Distributor ne jitna actual credit diya wo daalein. Ye ledger me payment ki tarah purane bills pe adjust hoga.</p>
          <div className="form-group"><label className="form-label">Credited amount ₹ *</label><input className="form-input" type="number" min="0" step="0.01" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="form-group"><label className="form-label">Credit date *</label><input className="form-input" value={date} onChange={(e) => setDate(e.target.value)} placeholder="DD-MM-YYYY" /></div>
          <div className="form-group"><label className="form-label">Credit note no.</label><input className="form-input" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Optional" /></div>
          {err && <div className="form-error">{err}</div>}
        </div>
        <div className="modal-footer"><button type="submit" className="btn btn-primary" disabled={busy}>Save credit</button></div>
      </form>
    </div>
  );
}

function RejectModal({ busy, onClose, onSubmit }) {
  const [restock, setRestock] = useState(false);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header"><h3>Return reject hua</h3><button className="btn btn-ghost btn-icon" onClick={onClose}><X size={16} /></button></div>
        <div className="modal-body">
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
            Maal wapas aa gaya, stock me wapas daalo
          </label>
        </div>
        <div className="modal-footer"><button className="btn btn-primary" disabled={busy} onClick={() => onSubmit(restock)}>Reject</button></div>
      </div>
    </div>
  );
}
