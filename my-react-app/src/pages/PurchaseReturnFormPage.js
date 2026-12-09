import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { ArrowLeft, Plus, X, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { purchaseReturnApi, distributorApi } from '../services/api';
import { formatDDMMYYYY, formatDDMMYYYYOr, ddmmyyyyToIso } from '../utils/dateFormat';
import { RETURN_REASONS, toBaseQty, lineValue, round2, rupees } from '../utils/purchaseReturn';

/**
 * New Purchase Return — web counterpart of mobile app/purchase-returns.js (view=new).
 * Opened from: Distributor detail "Return goods", Products batch row "Return this batch",
 * Expiry page "Return" (reason prefilled). Saving takes the qty out of stock straight away.
 */
export default function PurchaseReturnFormPage() {
  const { user } = useAuth();
  const userId = user?.id;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const pDistributorId = params.get('distributorId');
  const pBatchId = params.get('batchId');
  const pProductId = params.get('productId');
  const pReason = params.get('reason');
  const pBillItemId = params.get('billItemId');
  const pQty = params.get('qtyBase');

  const [distributors, setDistributors] = useState([]);
  const [distributorId, setDistributorId] = useState(pDistributorId || '');
  const [reason, setReason] = useState(RETURN_REASONS.some((r) => r.value === pReason) ? pReason : '');
  const [returnDate, setReturnDate] = useState(formatDDMMYYYY(new Date()));
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]);
  const [expectedOverride, setExpectedOverride] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    if (!userId) return;
    distributorApi.getDistributors(userId).then((res) => setDistributors(res.distributors || [])).catch(() => {});
  }, [userId]);

  useEffect(() => {
    if (!userId || !pBatchId) return;
    purchaseReturnApi
      .returnableBatches(userId, { productId: pProductId, distributorId: pDistributorId })
      .then((res) => {
        const batch = (res.batches || []).find((b) => b.batchId === pBatchId);
        if (!batch) {
          toast.error('Is batch me stock nahi bacha');
          return;
        }
        const want = pQty ? Math.min(Number(pQty), batch.quantityBase) : batch.quantityBase;
        setLines([newLine(batch, want, pBillItemId)]);
      })
      .catch((e) => toast.error(e.message));
  }, [userId, pBatchId]); // eslint-disable-line react-hooks/exhaustive-deps

  const itemsTotal = round2(lines.reduce((s, l) => s + (Number(l.value) || 0), 0));
  const expected = expectedOverride != null ? expectedOverride : String(itemsTotal);

  const updateLine = (idx, patch) =>
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (!next.valueEdited && ('packs' in patch || 'loose' in patch)) {
          next.value = String(lineValue(toBaseQty(next.packs, next.loose, next.batch.packSize), next.batch.packSize, next.batch.purchaseRate));
        }
        return next;
      })
    );

  const save = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!distributorId) errs.distributor = 'Distributor chuniye';
    if (!reason) errs.reason = 'Reason chuniye';
    if (!ddmmyyyyToIso(returnDate)) errs.returnDate = 'Date DD-MM-YYYY me daalein';
    if (lines.length === 0) errs.items = 'Kam se kam ek batch add karein';
    lines.forEach((l, i) => {
      const q = toBaseQty(l.packs, l.loose, l.batch.packSize);
      if (!(q > 0)) errs[`line${i}`] = 'Qty daalein';
      else if (q > l.batch.quantityBase + 0.0005) errs[`line${i}`] = `Stock sirf ${l.batch.quantityLabel} hai`;
    });
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setSaving(true);
    try {
      const res = await purchaseReturnApi.create(userId, {
        distributorId,
        reason,
        returnDate: ddmmyyyyToIso(returnDate),
        note: note.trim() || null,
        expectedAmount: expected === '' ? undefined : Number(expected),
        items: lines.map((l) => ({
          batchId: l.batch.batchId,
          qtyBase: toBaseQty(l.packs, l.loose, l.batch.packSize),
          expectedValue: l.value === '' ? undefined : Number(l.value),
          sourceBillItemId: l.sourceBillItemId || undefined,
        })),
      });
      toast.success(`${res.purchaseReturn.returnNumber} save ho gaya. Stock kam ho gaya.`);
      navigate(`/purchase-returns/${res.purchaseReturn.id}`, { replace: true });
    } catch (err) {
      toast.error(err.message || 'Save nahi ho paya');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn btn-ghost btn-icon" onClick={() => navigate(-1)}><ArrowLeft size={18} /></button>
          <h2>Return goods</h2>
        </div>
        <Link to="/purchase-returns" className="btn btn-ghost">All returns</Link>
      </div>

      <form className="card" onSubmit={save}>
        <div className="card-body">
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Distributor *</label>
              <select className={`form-input ${errors.distributor ? 'form-input-error' : ''}`} value={distributorId} onChange={(e) => setDistributorId(e.target.value)}>
                <option value="">Distributor chuniye</option>
                {distributors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              {errors.distributor && <div className="form-error">{errors.distributor}</div>}
            </div>
            <div className="form-group">
              <label className="form-label">Return date *</label>
              <input className={`form-input ${errors.returnDate ? 'form-input-error' : ''}`} value={returnDate} onChange={(e) => setReturnDate(e.target.value)} placeholder="DD-MM-YYYY" />
              {errors.returnDate && <div className="form-error">{errors.returnDate}</div>}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Reason *</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {RETURN_REASONS.map((r) => (
                <button type="button" key={r.value} className={`btn btn-sm ${reason === r.value ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setReason(r.value)}>
                  {r.label}
                </button>
              ))}
            </div>
            {errors.reason && <div className="form-error">{errors.reason}</div>}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '8px 0' }}>
            <label className="form-label" style={{ margin: 0 }}>Items *</label>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPickerOpen(true)}><Plus size={14} /> Batch add karein</button>
          </div>
          {errors.items && <div className="form-error">{errors.items}</div>}

          {lines.length > 0 && (
            <div className="table-container" style={{ marginBottom: 16 }}>
              <table>
                <thead>
                  <tr><th>Medicine / batch</th><th>Stock</th><th>Packs</th><th>Loose</th><th>Value ₹</th><th /></tr>
                </thead>
                <tbody>
                  {lines.map((l, idx) => (
                    <tr key={l.batch.batchId}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{l.batch.productName}</div>
                        <div style={{ fontSize: 12, color: '#6b7280' }}>Batch {l.batch.batchNumber} · Exp {formatDDMMYYYYOr(l.batch.expiryDate)}</div>
                        {errors[`line${idx}`] && <div className="form-error">{errors[`line${idx}`]}</div>}
                      </td>
                      <td style={{ fontSize: 13 }}>{l.batch.quantityLabel}</td>
                      <td>
                        <input className="form-input" type="number" min="0" step="any" style={{ width: 80 }} value={l.packs} onChange={(e) => updateLine(idx, { packs: e.target.value })}
                          title={(l.batch.packSize || 1) > 1 ? `${l.batch.packLabel}s (${l.batch.packSize} ${l.batch.baseUnit}s each)` : `${l.batch.baseUnit}s`} />
                      </td>
                      <td>
                        {(l.batch.packSize || 1) > 1
                          ? <input className="form-input" type="number" min="0" step="any" style={{ width: 80 }} value={l.loose} onChange={(e) => updateLine(idx, { loose: e.target.value })} title={`Loose ${l.batch.baseUnit}s`} />
                          : '—'}
                      </td>
                      <td>
                        <input className="form-input" type="number" min="0" step="0.01" style={{ width: 100 }} value={l.value} onChange={(e) => updateLine(idx, { value: e.target.value, valueEdited: true })} />
                      </td>
                      <td>
                        <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}><X size={14} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Expected amount ₹</label>
              <input className="form-input" type="number" min="0" step="0.01" value={expected} onChange={(e) => setExpectedOverride(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Note</label>
              <input className="form-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
            </div>
          </div>

          <p style={{ fontSize: 13, color: '#6b7280', marginBottom: 12 }}>
            Save karte hi ye qty stock se nikal jaayegi aur sale me nahi bikegi. Credit milne par "Mark as Credited" karein. Total: {rupees(itemsTotal)}
          </p>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Loader2 size={14} className="spin" /> : null} Save return
          </button>
        </div>
      </form>

      {pickerOpen && (
        <BatchPickerModal
          userId={userId}
          distributorId={distributorId}
          excludeIds={lines.map((l) => l.batch.batchId)}
          onClose={() => setPickerOpen(false)}
          onPick={(b) => {
            setPickerOpen(false);
            setLines((p) => [...p, newLine(b, null, null)]);
          }}
        />
      )}
    </div>
  );
}

function newLine(batch, qtyBase, sourceBillItemId) {
  const packSize = batch.packSize || 1;
  let packs = '';
  let loose = '';
  if (qtyBase != null && qtyBase > 0) {
    if (packSize > 1) {
      const whole = Math.floor(qtyBase / packSize);
      const rest = Math.round((qtyBase - whole * packSize) * 1000) / 1000;
      packs = String(whole);
      loose = rest ? String(rest) : '';
    } else {
      packs = String(qtyBase);
    }
  }
  const q = toBaseQty(packs, loose, packSize);
  return { batch, packs, loose, value: q > 0 ? String(lineValue(q, packSize, batch.purchaseRate)) : '', valueEdited: false, sourceBillItemId };
}

function BatchPickerModal({ userId, distributorId, excludeIds, onClose, onPick }) {
  const [q, setQ] = useState('');
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await purchaseReturnApi.returnableBatches(userId, { distributorId: distributorId || undefined, q: q.trim() || undefined });
        setBatches(res.batches || []);
      } catch {
        setBatches([]);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [userId, distributorId, q]);

  const shown = batches.filter((b) => !excludeIds.includes(b.batchId));

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640, width: '100%' }}>
        <div className="modal-header">
          <h3>Batch chuniye</h3>
          <button className="btn btn-ghost btn-icon" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <input className="form-input" autoFocus placeholder="Medicine ka naam" value={q} onChange={(e) => setQ(e.target.value)} />
          <div style={{ maxHeight: 420, overflowY: 'auto', marginTop: 12 }}>
            {loading && <div style={{ padding: 12, color: '#6b7280' }}>Loading…</div>}
            {!loading && shown.length === 0 && <div style={{ padding: 12, color: '#6b7280' }}>Stock wala koi batch nahi mila</div>}
            {shown.map((b) => (
              <button key={b.batchId} type="button" className="btn btn-ghost" style={{ width: '100%', justifyContent: 'space-between', textAlign: 'left', padding: '10px 8px' }} onClick={() => onPick(b)}>
                <span>
                  <div style={{ fontWeight: 600 }}>{b.productName}</div>
                  <div style={{ fontSize: 12, color: '#6b7280' }}>Batch {b.batchNumber} · Exp {formatDDMMYYYYOr(b.expiryDate)} · {b.quantityLabel}</div>
                </span>
                {b.fromThisDistributor && <span className="badge badge-primary">Isi distributor ka</span>}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
