import React, { Fragment, useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { billApi, distributorApi, productApi, gstinApi, ledgerApi } from '../services/api';
import { Save, Plus, Trash2, Loader, Check, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { checkLine, checkBillTotal, mrpWarning, rateSummary, costSummary, withAmountBasis } from '../utils/linePrice';
import { checkBillHeader, isExpiryBeforeInvoice, toIso, DATE_MESSAGES } from '../utils/dateRules';

const emptyItem = {
  name: '', manufacturer: '', batchNumber: '', expiryDate: '',
  hsnCode: '', quantity: 1, freeQuantity: 0, unit: 'pcs',
  mrp: '', rate: '', gstPercent: '', discountPercent: '', schemePercent: '', lineAmount: '',
};

// Prices as printed on the bill, in table order
const PRICE_COLUMNS = [
  { key: 'mrp', label: 'MRP', width: 80 },
  { key: 'rate', label: 'Rate', width: 80 },
  { key: 'discountPercent', label: 'Disc %', width: 60 },
  { key: 'schemePercent', label: 'Scheme %', width: 60 },
  { key: 'gstPercent', label: 'GST %', width: 60 },
  { key: 'lineAmount', label: 'Amount', width: 90 },
];
const pricesOf = (item) => Object.fromEntries(PRICE_COLUMNS.map(({ key }) => [key, item[key] ?? '']));

/** What the server saves: prices travel in linePrice, apart from the other item fields. */
const toSavedItem = ({ fromScan, reviewReason, ...item }) => ({ ...item, linePrice: pricesOf(item) });

export default function BillFormPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // photoPath: the bill photo stored on the server by parse-image (/uploads/bills/...)
  const { parsedData, ocrText, draftId, imageFile, photoPath } = location.state || {};
  // Keep the bill photo next to the invoice fields while the user fills them in
  const [imageUrl, setImageUrl] = useState(null);
  useEffect(() => {
    if (!imageFile || !/^image\//.test(imageFile.type || '')) return undefined;
    const url = URL.createObjectURL(imageFile);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);
  const [serverErrors, setServerErrors] = useState({});

  const [billData, setBillData] = useState({
    invoiceNumber: '',
    invoiceDate: '',
    distributorId: '',
    pharmacyName: '',
    subtotal: '',
    cgst: '',
    sgst: '',
    grandTotal: '',
    paymentType: 'credit',
  });

  const [items, setItems] = useState([{ ...emptyItem }]);
  const [distributors, setDistributors] = useState([]);
  const [saving, setSaving] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const [gstin, setGstin] = useState('');
  const [gstLoading, setGstLoading] = useState(false);

  // GSTIN → an existing distributor if we have one, otherwise a new one created from
  // the GST record, so the bill links to a real distributor either way
  const lookupGst = async () => {
    const value = gstin.trim().toUpperCase();
    if (value.length !== 15) { toast.error('Enter a valid 15-character GSTIN'); return; }
    setGstLoading(true);
    try {
      const found = await distributorApi.searchDistributors(user.id, value).catch(() => null);
      let dist = found?.distributors?.[0];
      if (dist) {
        toast.success(`Existing distributor “${dist.name}” matched by GSTIN`);
      } else {
        const res = await gstinApi.lookupGstin(value);
        const d = res.data;
        if (!res.valid || !d) { toast.error('No details found for this GSTIN'); return; }
        const created = await distributorApi.createDistributor(user.id, {
          name: d.tradeName || d.legalName || d.businessName,
          gstin: value,
          address: d.address?.full || (typeof d.address === 'string' ? d.address : ''),
        });
        dist = created.distributor || created;
        setDistributors((prev) => [...prev, dist]);
        toast.success(`Distributor “${dist.name}” added from GST`);
      }
      setBillData((prev) => ({ ...prev, distributorId: dist.id, pharmacyName: dist.name }));
    } catch (err) {
      toast.error(err.message || 'GST lookup failed');
    } finally {
      setGstLoading(false);
    }
  };

  // Only rows the AI doubted (needsReview) carry a check. Ticking it, or editing any
  // field of the row, marks it seen. Checks never block saving: unseen flagged rows
  // get one "Dekh liya?" prompt, same as the mobile app.
  const verifyRow = (index) => setItems((prev) => prev.map((it, i) => (i === index ? { ...it, humanVerified: true } : it)));
  const isFlaggedPending = (it) => it.fromScan && it.needsReview && !it.humanVerified && (it.name || '').trim();
  const [reviewAsked, setReviewAsked] = useState(false);
  const [reviewPrompt, setReviewPrompt] = useState(0);
  const showFirstFlaggedRow = () => {
    setReviewPrompt(0);
    const index = items.findIndex(isFlaggedPending);
    const row = index >= 0 && document.getElementById(`bill-item-row-${index}`);
    if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const searchProducts = async (query, index) => {
    if (!query || query.length < 2) {
      setSearchResults([]);
      setActiveSearchIndex(-1);
      return;
    }
    try {
      const res = await productApi.searchProducts(user.id, query, 5, true);
      setSearchResults(res.products || []);
      setActiveSearchIndex(index);
    } catch {
      setSearchResults([]);
    }
  };

  const selectProduct = (index, product) => {
    setItems(prev => prev.map((item, i) => {
      if (i !== index) return item;
      return {
        ...item,
        productId: product.id,
        name: product.name,
        manufacturer: product.manufacturer || item.manufacturer,
        hsnCode: product.hsnCode || item.hsnCode,
        // Prices stay as printed on this bill; the catalog's are not this bill's
      };
    }));
    setSearchResults([]);
    setActiveSearchIndex(-1);
  };

  useEffect(() => {
    if (user?.id) {
      distributorApi.getDistributors(user.id).then(res => {
        setDistributors(res.distributors || []);
      }).catch(() => {});
    }
  }, [user?.id]);

  // Helper: convert value to string for form fields, preserving 0 as '0'
  const toStr = (val) => (val != null && val !== '' && val !== undefined) ? String(val) : '';

  // Pre-fill from parsed data
  useEffect(() => {
    if (parsedData) {
      console.log('[BillForm] Received parsedData:', JSON.stringify(parsedData, null, 2));
      setBillData(prev => ({
        ...prev,
        invoiceNumber: toStr(parsedData.invoiceNumber || parsedData.invoice_number),
        // <input type="date"> needs YYYY-MM-DD; the AI hands back DD-MM-YYYY
        invoiceDate: toIso(toStr(parsedData.invoiceDate || parsedData.invoice_date)) || '',
        pharmacyName: toStr(parsedData.pharmacyName || parsedData.pharmacy_name || parsedData.distributorName),
        subtotal: toStr(parsedData.subtotal),
        cgst: toStr(parsedData.cgst),
        sgst: toStr(parsedData.sgst),
        // Always typed by the user from the bill, never pre-filled from a scan or a file.
        // A draft brings back the total the user had typed.
        grandTotal: draftId ? toStr(parsedData.grandTotal) : '',
        paymentType: parsedData.paymentType || 'credit',
      }));

      const parsedItems = parsedData.items || parsedData.lineItems || [];
      console.log('[BillForm] Parsed items count:', parsedItems.length);
      if (parsedItems.length > 0) {
        setItems(parsedItems.map(item => ({
          name: toStr(item.name || item.item_name || item.productName),
          manufacturer: toStr(item.manufacturer),
          batchNumber: toStr(item.batchNumber || item.batch_number || item.batch),
          expiryDate: toStr(item.expiryDate || item.expiry_date || item.expiry),
          hsnCode: toStr(item.hsnCode || item.hsn_code || item.hsn),
          quantity: item.quantity ?? item.qty ?? 1,
          freeQuantity: item.freeQuantity ?? item.free_quantity ?? item.free ?? 0,
          unit: item.unit || 'pcs',
          // Only what was read from the price columns of a bill; linePriceRead is the AI's
          // first reading and is never edited
          ...Object.fromEntries(PRICE_COLUMNS.map(({ key }) => [key, toStr(item.linePrice?.[key])])),
          linePriceRead: item.linePriceRead,
          // Scanned rows the AI doubted get a check (never blocks saving)
          fromScan: true,
          humanVerified: false,
          needsReview: !!item.needsReview,
          reviewReason: item.reviewReason || [],
        })));
      }
    }
  }, [parsedData]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateBillField = (field, value) => {
    setBillData(prev => ({ ...prev, [field]: value }));
  };

  const updateItem = (index, field, value) => {
    setItems(prev => prev.map((item, i) => {
      if (i !== index) return item;
      const updated = { ...item, [field]: value };
      // The user edited the row, so they have seen it. Price cells have their own check.
      if (item.fromScan && !PRICE_COLUMNS.some(({ key }) => key === field)) updated.humanVerified = true;
      return updated;
    }));
  };

  // Keyboard navigation for Excel-like feel
  const handleKeyDown = (e, rowIndex, field) => {
    const cols = ['name', 'batchNumber', 'expiryDate', 'quantity', 'freeQuantity', ...PRICE_COLUMNS.map(({ key }) => key)];
    const colIndex = cols.indexOf(field);

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      let nextRow = rowIndex;
      let nextField = field;
      
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        nextRow = Math.max(0, rowIndex - 1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        nextRow = Math.min(items.length - 1, rowIndex + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // Only jump if cursor is at the edge to allow normal text editing
        try {
          const input = e.target;
          if (input.type !== 'number') {
            if (e.key === 'ArrowLeft' && input.selectionStart > 0) return;
            if (e.key === 'ArrowRight' && input.selectionEnd < input.value.length) return;
          }
        } catch (err) {
          // Fallback if selection properties are unsupported
        }

        e.preventDefault();
        if (e.key === 'ArrowLeft') {
          if (colIndex > 0) {
            nextField = cols[colIndex - 1];
          } else if (rowIndex > 0) {
            nextRow = rowIndex - 1;
            nextField = cols[cols.length - 1];
          }
        } else if (e.key === 'ArrowRight') {
          if (colIndex < cols.length - 1) {
            nextField = cols[colIndex + 1];
          } else if (rowIndex < items.length - 1) {
            nextRow = rowIndex + 1;
            nextField = cols[0];
          }
        }
      }
      
      if (nextRow !== rowIndex || nextField !== field) {
        setTimeout(() => {
          const nextInput = document.getElementById(`input-${nextRow}-${nextField}`);
          if (nextInput) {
            nextInput.focus();
            nextInput.select();
          }
        }, 0);
      }
    }
  };

  const addItem = () => setItems(prev => [...prev, { ...emptyItem }]);

  const removeItem = (index) => {
    if (items.length === 1) {
      toast.error('Bill must have at least one item');
      return;
    }
    setItems(prev => prev.filter((_, i) => i !== index));
  };

  // Real-time totals — always computed fresh from items
  const calculateTotals = () => {
    let subtotal = 0;  // sum of (qty × rate × (1-disc%) × (1-scheme%))
    let totalGst = 0;  // sum of per-item GST amounts

    items.forEach(item => {
      const qty = parseFloat(item.quantity) || 0;
      const rate = parseFloat(item.rate) || 0;
      const disc = parseFloat(item.discountPercent) || 0;
      const scheme = parseFloat(item.schemePercent) || 0;
      const gstPct = parseFloat(item.gstPercent) || 0;

      const afterDisc = qty * rate * (1 - disc / 100) * (1 - scheme / 100);
      subtotal += afterDisc;
      totalGst += afterDisc * gstPct / 100;
    });

    const cgst = totalGst / 2;
    const sgst = totalGst / 2;
    // Aggregate GST %: totalGst / subtotal × 100
    const aggGstPct = subtotal > 0 ? (totalGst / subtotal) * 100 : 0;
    const cgstPct = aggGstPct / 2;
    const sgstPct = aggGstPct / 2;

    return {
      subtotal: subtotal.toFixed(2),
      cgst: cgst.toFixed(2),
      sgst: sgst.toFixed(2),
      totalGst: totalGst.toFixed(2),
      aggGstPct: aggGstPct % 1 === 0 ? aggGstPct.toFixed(0) : aggGstPct.toFixed(1),
      cgstPct: cgstPct % 1 === 0 ? cgstPct.toFixed(0) : cgstPct.toFixed(1),
      sgstPct: sgstPct % 1 === 0 ? sgstPct.toFixed(0) : sgstPct.toFixed(1),
    };
  };

  // Park an unfinished bill. Nothing touches stock or the ledger until it is confirmed.
  const handleSaveDraft = async () => {
    setSaving(true);
    try {
      const totals = calculateTotals();
      const draftData = {
        ...billData,
        subtotal: parseFloat(totals.subtotal),
        cgst: parseFloat(billData.cgstOverride || totals.cgst),
        sgst: parseFloat(billData.sgstOverride || totals.sgst),
        totalGst: parseFloat(totals.totalGst),
        items: items.filter((item) => item.name.trim()).map(toSavedItem),
        billType: 'purchase',
      };
      await billApi.saveDraft(user.id, draftData, ocrText || '', photoPath || '');
      if (draftId) await billApi.deleteBill(draftId).catch(() => {}); // the new draft replaces it
      toast.success('Saved as draft');
      navigate('/drafts');
    } catch (err) {
      toast.error(err.message || 'Failed to save draft');
    } finally {
      setSaving(false);
    }
  };

  const headerCheck = checkBillHeader(billData);
  const headerErrors = { ...serverErrors, ...headerCheck.errors };
  const headerOk = Object.keys(headerCheck.errors).length === 0;

  // "₹X advance pada hai, is bill me adjust karein?" — only on the user's yes
  const askOnAccount = async (prompt) => {
    if (!prompt) return;
    if (!window.confirm(`${prompt.message}\n\nOK = Haan, adjust karein · Cancel = Na`)) return;
    try {
      const res = await ledgerApi.applyOnAccount(prompt.billId);
      toast.success(`₹${Number(res.applied || 0).toLocaleString('en-IN')} advance adjust ho gaya`);
    } catch (err) {
      toast.error(err.message || 'Advance adjust nahi ho paya');
    }
  };

  const handleSave = async (confirmOldDate = false, skipReview = false) => {
    if (!items[0]?.name) {
      toast.error('Please add at least one item');
      return;
    }
    if (!headerOk) {
      toast.error(Object.values(headerCheck.errors)[0]);
      return;
    }
    const pending = items.filter(isFlaggedPending).length;
    if (pending > 0 && !reviewAsked && !skipReview) {
      setReviewAsked(true);
      setReviewPrompt(pending);
      return;
    }
    if (headerCheck.oldDateWarning && !confirmOldDate) {
      if (!window.confirm(DATE_MESSAGES.oldInvoice)) return;
      confirmOldDate = true;
    }
    setSaving(true);
    setServerErrors({});
    try {
      const totals = calculateTotals();
      const saveData = {
        ...billData,
        // Always use live-calculated values — never stale OCR prefill
        subtotal: parseFloat(totals.subtotal),
        cgst: parseFloat(billData.cgstOverride || totals.cgst),
        sgst: parseFloat(billData.sgstOverride || totals.sgst),
        totalGst: parseFloat(totals.totalGst),
        items: items.filter(item => item.name.trim()).map(toSavedItem),
        billType: 'purchase',
      };

      const res = await billApi.saveBill(user.id, saveData, ocrText || '', photoPath || '', { confirmOldDate });

      // If editing a draft, delete the draft after successful save
      if (draftId) {
        try {
          await billApi.deleteBill(draftId);
          console.log('[BillForm] Draft deleted after conversion:', draftId);
        } catch (delErr) {
          console.warn('[BillForm] Failed to delete draft (non-fatal):', delErr.message);
        }
      }

      toast.success(draftId ? 'Draft saved as bill!' : 'Bill saved successfully!');
      await askOnAccount(res.onAccountPrompt);
      navigate('/bills');
    } catch (err) {
      // A duplicate isn't a failure to retry — the bill is already in the books and
      // saving again would double-count its stock. Same handling as the mobile app.
      if (err.status === 409) {
        toast.error(err.message || 'This invoice is already saved.', { duration: 6000 });
      } else if (err.code === 'CONFIRM_OLD_INVOICE_DATE') {
        setSaving(false);
        if (window.confirm(DATE_MESSAGES.oldInvoice)) handleSave(true);
        return;
      } else if (err.code === 'INVALID_BILL_DETAILS') {
        const fe = {};
        for (const e of err.details?.errors || []) fe[e.field] = e.message;
        setServerErrors(fe);
        toast.error(err.message);
      } else {
        toast.error(err.message || 'Failed to save bill');
      }
    } finally {
      setSaving(false);
    }
  };

  const totals = calculateTotals();
  const priceLines = withAmountBasis(items.map((item) => ({
    ...pricesOf(item), quantity: item.quantity, freeQuantity: item.freeQuantity,
  })));
  const totalCheck = checkBillTotal(priceLines, billData.grandTotal);

  // MRP the same batches had on earlier bills, for the "MRP alag hai" warning
  const batchList = JSON.stringify(items.map(({ name, batchNumber }) => ({ name, batchNumber })));
  const [previousMrps, setPreviousMrps] = useState({ key: '', mrps: [] });
  useEffect(() => {
    if (!user?.id || !/"batchNumber":"[^"]/.test(batchList)) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      billApi.getPreviousMrps(user.id, JSON.parse(batchList))
        .then((res) => current && setPreviousMrps({ key: batchList, mrps: res.mrps || [] }))
        .catch(() => {}); // only a warning: the bill can be saved without it
    }, 600);
    return () => { current = false; clearTimeout(timer); };
  }, [user?.id, batchList]);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <h2 style={{ fontSize: 24, fontWeight: 700 }}>
            Bill Form
            {draftId && (
              <span style={{
                marginLeft: 10, fontSize: 12, fontWeight: 600,
                background: '#FEF3C7', color: '#92400E', border: '1px solid #FDE68A',
                borderRadius: 999, padding: '3px 10px', verticalAlign: 'middle',
              }}>
                Editing Draft
              </span>
            )}
          </h2>
          <p style={{ color: '#6b7280', fontSize: 14 }}>
            {draftId ? 'Edit the draft and save as a final bill' : 'Review and edit parsed bill data'}
          </p>
        </div>
        <button className="btn btn-secondary" style={{ marginRight: 8 }} onClick={handleSaveDraft} disabled={saving}>Save as Draft</button>
        <button className="btn btn-primary" onClick={() => handleSave(false)} disabled={saving || !headerOk}
          title={headerOk ? undefined : 'Invoice number aur date sahi bharein'}>
          {saving ? <Loader size={16} className="spinner" /> : <Save size={16} />}
          Save Bill
        </button>
      </div>

      {imageUrl && (
        <div className="card" style={{ marginBottom: 16, position: 'sticky', top: 8, zIndex: 5 }}>
          <div className="card-body" style={{ padding: 8 }}>
            <a href={imageUrl} target="_blank" rel="noreferrer" title="Open full size">
              <img src={imageUrl} alt="Bill" style={{ width: '100%', maxHeight: 260, objectFit: 'contain', background: '#0f172a', borderRadius: 8 }} />
            </a>
          </div>
        </div>
      )}

      {/* Bill Metadata */}
      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-header"><h3>Bill Details</h3></div>
        <div className="card-body">
          <div className="form-row-3">
            <div className="form-group">
              <label className="form-label">Invoice Number *</label>
              <input className={`form-input ${headerErrors.invoiceNumber ? 'form-input-error' : ''}`} value={billData.invoiceNumber} onChange={e => updateBillField('invoiceNumber', e.target.value)} placeholder="INV-001" />
              {headerErrors.invoiceNumber && <div className="form-error">{headerErrors.invoiceNumber}</div>}
            </div>
            <div className="form-group">
              <label className="form-label">Invoice Date *</label>
              <input className={`form-input ${headerErrors.invoiceDate ? 'form-input-error' : ''}`} type="date" value={billData.invoiceDate} onChange={e => updateBillField('invoiceDate', e.target.value)} />
              {headerErrors.invoiceDate && <div className="form-error">{headerErrors.invoiceDate}</div>}
            </div>
            <div className="form-group">
              <label className="form-label">Payment Type</label>
              <select className="form-input" value={billData.paymentType} onChange={e => updateBillField('paymentType', e.target.value)}>
                <option value="credit">Credit</option>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
              </select>
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Distributor</label>
              <select className="form-input" value={billData.distributorId} onChange={e => updateBillField('distributorId', e.target.value)}>
                <option value="">Select Distributor</option>
                {distributors.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Pharmacy / Distributor Name</label>
              <input className="form-input" value={billData.pharmacyName} onChange={e => updateBillField('pharmacyName', e.target.value)} placeholder="Distributor name" />
            </div>
          </div>
          <div className="form-group" style={{ maxWidth: 420 }}>
            <label className="form-label">Find distributor by GSTIN</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="form-input" maxLength={15} placeholder="e.g. 27AAPFU0939F1ZV" value={gstin} onChange={e => setGstin(e.target.value.toUpperCase())} />
              <button type="button" className="btn btn-secondary" disabled={gstLoading} onClick={lookupGst}>
                {gstLoading ? <Loader size={14} className="spinner" /> : <Search size={14} />} Lookup
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bill Items */}
      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-header">
          <h3>Bill Items ({items.length})</h3>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-secondary btn-sm" onClick={addItem}>
              <Plus size={14} /> Add Item
            </button>
          </div>
        </div>
        <div className="table-container">
          <table className="bill-items-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Batch</th>
                <th>Expiry</th>
                <th>Qty</th>
                <th>Free</th>
                <th title="Qty + Free — what actually enters stock">Total</th>
                {PRICE_COLUMNS.map(({ key, label }) => <th key={key}>{label}</th>)}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => {
                const line = priceLines[index];
                const check = checkLine(line);
                const failed = check.status === 'fail';
                const warning = mrpWarning(item.mrp, previousMrps.key === batchList ? previousMrps.mrps[index] : null);
                return (
                <Fragment key={index}>
                <tr id={`bill-item-row-${index}`} title={(item.reviewReason || []).join(' • ') || undefined}
                  style={{ background: isFlaggedPending(item) ? '#fef08a' : failed ? '#FEF3C7' : undefined }}>
                  <td>{index + 1}</td>
                  <td style={{ position: 'relative' }}>
                    <input 
                      id={`input-${index}-name`} 
                      className="form-input" 
                      value={item.name} 
                      onChange={e => {
                        const val = e.target.value;
                        updateItem(index, 'name', val);
                        searchProducts(val, index);
                      }} 
                      onFocus={() => { if (item.name) searchProducts(item.name, index); }}
                      onBlur={() => setTimeout(() => { if (activeSearchIndex === index) setActiveSearchIndex(-1) }, 200)}
                      onKeyDown={e => handleKeyDown(e, index, 'name')} 
                      placeholder="Item name" 
                      style={{ minWidth: 150 }} 
                    />
                    {activeSearchIndex === index && searchResults.length > 0 && (
                      <div style={{
                        position: 'absolute', top: '100%', left: 0,
                        background: 'white', border: '1px solid #e5e7eb',
                        borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                        zIndex: 10, maxHeight: 200, overflowY: 'auto', minWidth: 250
                      }}>
                        {searchResults.map(p => (
                          <button
                            type="button"
                            key={p.id}
                            onClick={() => selectProduct(index, p)}
                            style={{
                              display: 'block', width: '100%', padding: '8px 12px',
                              textAlign: 'left', border: 'none', background: 'none',
                              cursor: 'pointer', fontSize: 13,
                            }}
                            onMouseOver={e => e.currentTarget.style.background = '#f3f4f6'}
                            onMouseOut={e => e.currentTarget.style.background = 'none'}
                          >
                            <div style={{ fontWeight: 500 }}>{p.name}</div>
                            <div style={{ fontSize: 11, color: '#6b7280' }}>
                              MRP: ₹{p.defaultMrp || 0} | Rate: ₹{p.defaultRate || p.sellingRate || 0} | GST: {p.gstPercent || 0}%
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2, paddingLeft: 2 }}>
                      {item.batchNumber && <span>Batch: {item.batchNumber} </span>}
                      {item.expiryDate && <span>Exp: {item.expiryDate}</span>}
                    </div>
                  </td>
                  <td><input id={`input-${index}-batchNumber`} className="form-input" value={item.batchNumber} onChange={e => updateItem(index, 'batchNumber', e.target.value)} onKeyDown={e => handleKeyDown(e, index, 'batchNumber')} placeholder="Batch" style={{ width: 80 }} /></td>
                  <td>
                    <input id={`input-${index}-expiryDate`} className="form-input" value={item.expiryDate} onChange={e => updateItem(index, 'expiryDate', e.target.value)} onKeyDown={e => handleKeyDown(e, index, 'expiryDate')} placeholder="MM/YY" style={{ width: 80 }} />
                    {isExpiryBeforeInvoice(item.expiryDate, billData.invoiceDate) && (
                      <div style={{ fontSize: 11, color: '#b45309', fontWeight: 600, marginTop: 2 }}>⚠ {DATE_MESSAGES.expiryBeforeInvoice}</div>
                    )}
                  </td>
                  <td><input id={`input-${index}-quantity`} className="form-input" type="number" min="0" value={item.quantity} onChange={e => updateItem(index, 'quantity', e.target.value)} onKeyDown={e => handleKeyDown(e, index, 'quantity')} style={{ width: 60 }} /></td>
                  <td><input id={`input-${index}-freeQuantity`} className="form-input" type="number" min="0" value={item.freeQuantity ?? ''} onChange={e => updateItem(index, 'freeQuantity', e.target.value)} onKeyDown={e => handleKeyDown(e, index, 'freeQuantity')} placeholder="0" style={{ width: 55 }} /></td>
                  <td style={{ color: 'var(--primary)', fontWeight: 700, minWidth: 48 }}>
                    {(parseFloat(item.quantity) || 0) + (parseFloat(item.freeQuantity) || 0)}
                  </td>
                  {PRICE_COLUMNS.map(({ key, label, width }) => (
                    <td key={key}>
                      <input id={`input-${index}-${key}`} aria-label={label} className="form-input" type="number" min="0" step="any" value={item[key]}
                        onChange={e => updateItem(index, key, e.target.value)} onKeyDown={e => handleKeyDown(e, index, key)} placeholder="-" style={{ width }} />
                    </td>
                  ))}
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {item.fromScan && item.needsReview && (item.humanVerified
                      ? <Check size={15} style={{ color: '#059669', verticalAlign: 'middle' }} aria-label="Checked" />
                      : <button type="button" className="btn btn-sm btn-primary"
                          title={(item.reviewReason || []).join(' • ') || 'Confirm this row matches the bill'} onClick={() => verifyRow(index)}>
                          Check
                        </button>)}
                    <button className="btn btn-ghost btn-icon" aria-label="Remove item" onClick={() => removeItem(index)}>
                      <Trash2 size={14} style={{ color: '#dc2626' }} />
                    </button>
                  </td>
                </tr>
                {check.status !== 'empty' && (
                  <tr style={{ background: failed ? '#FEF3C7' : undefined }}>
                    <td />
                    <td colSpan={PRICE_COLUMNS.length + 7} style={{ fontSize: 12, paddingTop: 0 }}>
                      <span style={{ fontWeight: 600 }}>{[rateSummary(line, { excludeGst: user?.netRateExcludesGst === true }), costSummary(line)].filter(Boolean).join(' · ')}</span>
                      {[...check.reasons.map((r) => r.text), warning].filter(Boolean).map((text) => (
                        <div key={text} style={{ color: '#92400E', marginTop: 2 }}>⚠ {text}</div>
                      ))}
                    </td>
                  </tr>
                )}
                </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Totals */}
      <div className="card">
        <div className="card-header">
          <h3>Bill Summary</h3>
        </div>
        <div className="card-body">
          <div className="bill-summary" style={{ maxWidth: 460, marginLeft: 'auto' }}>

            {/* Subtotal row */}
            <div className="bill-summary-row">
              <span style={{ color: '#374151' }}>Subtotal (before tax)</span>
              <span style={{ fontWeight: 600 }}>₹{totals.subtotal}</span>
            </div>

            {/* CGST row: % + ₹ */}
            <div className="bill-summary-row" style={{ alignItems: 'center' }}>
              <span style={{ color: '#4b5563' }}>
                CGST
                {parseFloat(totals.cgstPct) > 0 && (
                  <span style={{
                    marginLeft: 6, fontSize: 11, fontWeight: 700,
                    background: '#DBEAFE', color: '#1d4ed8',
                    borderRadius: 999, padding: '1px 7px',
                  }}>{totals.cgstPct}%</span>
                )}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>₹</span>
                <input
                  className="form-input"
                  style={{ width: 90, textAlign: 'right' }}
                  value={billData.cgstOverride !== undefined ? billData.cgstOverride : totals.cgst}
                  onChange={e => updateBillField('cgstOverride', e.target.value)}
                  title="Edit to override calculated CGST"
                />
              </div>
            </div>

            {/* SGST row: % + ₹ */}
            <div className="bill-summary-row" style={{ alignItems: 'center' }}>
              <span style={{ color: '#4b5563' }}>
                SGST
                {parseFloat(totals.sgstPct) > 0 && (
                  <span style={{
                    marginLeft: 6, fontSize: 11, fontWeight: 700,
                    background: '#DBEAFE', color: '#1d4ed8',
                    borderRadius: 999, padding: '1px 7px',
                  }}>{totals.sgstPct}%</span>
                )}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>₹</span>
                <input
                  className="form-input"
                  style={{ width: 90, textAlign: 'right' }}
                  value={billData.sgstOverride !== undefined ? billData.sgstOverride : totals.sgst}
                  onChange={e => updateBillField('sgstOverride', e.target.value)}
                  title="Edit to override calculated SGST"
                />
              </div>
            </div>

            {/* Total GST summary line */}
            {parseFloat(totals.totalGst) > 0 && (
              <div className="bill-summary-row" style={{ background: '#EFF6FF', borderRadius: 6, padding: '6px 10px', margin: '2px 0' }}>
                <span style={{ fontWeight: 700, color: '#1d4ed8' }}>
                  Total GST
                  {parseFloat(totals.aggGstPct) > 0 && (
                    <span style={{
                      marginLeft: 6, fontSize: 12, fontWeight: 700,
                      background: '#1d4ed8', color: 'white',
                      borderRadius: 999, padding: '1px 8px',
                    }}>{totals.aggGstPct}%</span>
                  )}
                </span>
                <span style={{ fontWeight: 700, color: '#1d4ed8' }}>₹{totals.totalGst}</span>
              </div>
            )}

            {/* Grand Total */}
            <div className="bill-summary-row total" style={{ alignItems: 'center' }}>
              <label htmlFor="bill-grand-total">Grand Total (bill dekh ke daalein)</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>₹</span>
                <input
                  className="form-input"
                  style={{ width: 110, textAlign: 'right', fontWeight: 700, fontSize: 15 }}
                  id="bill-grand-total"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={billData.grandTotal}
                  onChange={e => updateBillField('grandTotal', e.target.value)}
                />
              </div>
            </div>

            {totalCheck.text && (
              <div style={{
                fontSize: 13, fontWeight: 600, marginTop: 8, borderRadius: 8, padding: '8px 12px',
                ...(totalCheck.state === 'match' ? { color: '#047857', background: '#ECFDF5' }
                  : totalCheck.state === 'diff' ? { color: '#92400E', background: '#FEF3C7' }
                    : { color: '#475569', background: '#F1F5F9' }),
              }}>
                {totalCheck.text}
              </div>
            )}
          </div>
        </div>
      </div>
      {reviewPrompt > 0 && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: 420 }}>
            <div className="modal-header"><h3>Shak wali rows</h3></div>
            <div className="modal-body">{reviewPrompt} row{reviewPrompt === 1 ? '' : 's'} me shak hai. Dekh liya?</div>
            <div className="modal-footer" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={showFirstFlaggedRow}>Dikhao</button>
              <button className="btn btn-primary" onClick={() => { setReviewPrompt(0); handleSave(false, true); }}>Save karo</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
