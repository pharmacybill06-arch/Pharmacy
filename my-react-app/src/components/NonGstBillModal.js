import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { billApi, getFileUrl, NON_GST_REASONS } from '../services/api';
import { isoToDdmmyyyy, formatDDMMYYYYOr } from '../utils/dateFormat';
import { todayIstDDMMYYYY } from '../utils/dateRules';

const FIELD_LABEL = {
  amount: 'Amount', invoiceDate: 'Date', invoiceNumber: 'Number', nonGstReason: 'Wajah', note: 'Note', photo: 'Photo', archived: 'Archive',
};

function reasonLabel(code) {
  return NON_GST_REASONS.find((r) => r.code === code)?.label || code || '';
}

function historyValue(field, value) {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'nonGstReason') return reasonLabel(value);
  if (field === 'invoiceDate') return isoToDdmmyyyy(value) || value;
  if (field === 'archived') return value === 'true' ? 'Archived' : 'Active';
  if (field === 'photo') return 'photo';
  return value;
}

/**
 * Bina GST ka bill — add (bill null) or edit. Web counterpart of mobile NonGstBillScreen:
 * amount + date + wajah, optional number (blank = KB-xxx) / note / photo. No items, no
 * stock. No delete, only Archive.
 */
export default function NonGstBillModal({ userId, distributor, bill = null, onClose, onSaved }) {
  const isEdit = !!bill;
  const [amount, setAmount] = useState(isEdit ? String(bill.grandTotal ?? '') : '');
  const [dateStr, setDateStr] = useState(isEdit ? isoToDdmmyyyy(bill.invoiceDate) : todayIstDDMMYYYY());
  const [number, setNumber] = useState(isEdit ? bill.invoiceNumber || '' : '');
  const [reason, setReason] = useState(isEdit ? bill.nonGstReason : '');
  const [note, setNote] = useState(isEdit ? bill.remarks || '' : '');
  const [file, setFile] = useState(null);
  const [photoPath, setPhotoPath] = useState(isEdit ? bill.filePath || '' : '');
  const [history, setHistory] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isEdit) return;
    billApi.getBillEditHistory(bill.id).then((r) => setHistory(r.history || [])).catch(() => {});
  }, [isEdit, bill]);

  const save = async (e, confirmOldDate = false) => {
    if (e) e.preventDefault();
    setError(null);
    const amountNum = parseFloat(amount);
    if (!(amountNum > 0)) return setError('Amount zaroori hai');
    if (!/^\d{2}-\d{2}-\d{4}$/.test(dateStr.trim())) return setError('Date zaroori hai (DD-MM-YYYY)');
    if (!reason) return setError('Wajah chunein');
    setSaving(true);
    try {
      const payload = { amount: amountNum, invoiceDate: dateStr.trim(), invoiceNumber: number.trim(), nonGstReason: reason, note, confirmOldDate };
      let res;
      if (isEdit) {
        res = await billApi.updateNonGstBill(bill.id, payload);
        if (file) await billApi.uploadNonGstPhoto(userId, bill.id, file);
        toast.success(res.released > 0 ? `Saved. ₹${res.released} advance me gaya.` : 'Bill update ho gaya');
      } else {
        res = await billApi.createNonGstBill(userId, { ...payload, distributorId: distributor.id });
        if (file) {
          try { await billApi.uploadNonGstPhoto(userId, res.bill.id, file); } catch (err) {
            toast.error('Bill save ho gaya, photo nahi. Baad me bill khol ke jod sakte hain.');
          }
        }
        toast.success(`Bina GST bill ${res.bill.invoiceNumber} jud gaya`);
      }
      onSaved(res);
    } catch (err) {
      if (err.code === 'CONFIRM_OLD_INVOICE_DATE') {
        if (window.confirm(`${err.message}\n\nOK = Haan, sahi hai`)) { setSaving(false); return save(null, true); }
      } else {
        setError(err.details?.errors?.[0]?.message || err.message || 'Save nahi hua');
      }
    } finally {
      setSaving(false);
    }
    return undefined;
  };

  const archive = async () => {
    if (!window.confirm('Archive karein? Bill khata se hat jayega (delete nahi hoga). Is bill pe lagi payment advance me chali jayegi.')) return;
    try {
      const res = await billApi.archiveNonGstBill(bill.id);
      toast.success(res.released > 0 ? `Archive ho gaya. ₹${res.released} advance me gaya.` : 'Archive ho gaya');
      onSaved(res);
    } catch (err) {
      setError(err.message || 'Archive nahi hua');
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={save} style={{ maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="modal-header"><h3>{isEdit ? `Bina GST bill ${bill.invoiceNumber || ''}` : 'Bina GST ka bill'}</h3></div>
        <div className="modal-body">
          <p style={{ fontSize: 13, color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '8px 10px', marginBottom: 12 }}>
            {distributor?.name ? `${distributor.name} · ` : ''}Is bill ka stock nahi chadhega aur items nahi puche jayenge.
          </p>
          <div className="form-group">
            <label className="form-label">Amount (₹) *</label>
            <input className="form-input" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </div>
          <div className="form-group">
            <label className="form-label">Date *</label>
            <input className="form-input" value={dateStr} onChange={(e) => setDateStr(e.target.value)} placeholder="DD-MM-YYYY" />
          </div>
          <div className="form-group">
            <label className="form-label">Number (optional)</label>
            <input className="form-input" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Khali chhodein: app KB-001 jaisa number dega" />
          </div>
          <div className="form-group">
            <label className="form-label">Wajah *</label>
            {NON_GST_REASONS.map((r) => (
              <label key={r.code} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0', cursor: 'pointer' }}>
                <input type="radio" name="nonGstReason" checked={reason === r.code} onChange={() => setReason(r.code)} />
                {r.label}
              </label>
            ))}
          </div>
          <div className="form-group">
            <label className="form-label">Note (optional)</label>
            <input className="form-input" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label">Photo (optional)</label>
            {photoPath && !file && (
              <a href={getFileUrl(photoPath)} target="_blank" rel="noreferrer" style={{ display: 'block', marginBottom: 6, fontSize: 13 }}>Photo dekhein</a>
            )}
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { setFile(e.target.files?.[0] || null); setPhotoPath(''); }} />
          </div>
          {error && <div className="form-error">{error}</div>}

          {isEdit && history.length > 0 && (
            <div style={{ marginTop: 16, borderTop: '1px solid #e5e7eb', paddingTop: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Edit history</div>
              {history.map((h) => (
                <div key={h.id} style={{ fontSize: 12, color: '#374151', padding: '4px 0' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{formatDDMMYYYYOr(h.editedAt, '')} · </span>
                  {FIELD_LABEL[h.field] || h.field}: {historyValue(h.field, h.oldValue)} → {historyValue(h.field, h.newValue)}
                  {h.note && <div style={{ color: '#b45309' }}>{h.note}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="modal-footer">
          {isEdit && <button type="button" className="btn btn-secondary" style={{ color: '#dc2626', marginRight: 'auto' }} onClick={archive}>Archive</button>}
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : isEdit ? 'Save' : 'Bill jodo'}</button>
        </div>
      </form>
    </div>
  );
}
