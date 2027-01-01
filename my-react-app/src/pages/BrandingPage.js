import React, { useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Save, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { brandingApi } from '../services/api';
import { THEMES, cleanInitials, getBranding, makeInitials } from '../constants/brandThemes';
import ShopLogo from '../components/ShopLogo';
import LogoCropper from '../components/LogoCropper';

const MAX_BYTES = 2 * 1024 * 1024;
const READY_LOGOS = [['circle', 'Circle'], ['capsule', 'Capsule'], ['name', 'Only name']];

const readImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => resolve({ url, file, width: img.naturalWidth, height: img.naturalHeight });
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This photo cannot be opened. Choose a PNG or JPG.')); };
  img.src = url;
});

/** The shop's name, logo and colour. Also the optional second step of signup (?setup=1). */
export default function BrandingPage() {
  const { user, updateUser } = useAuth();
  const navigate = useNavigate();
  const setup = useSearchParams()[0].get('setup') === '1';
  const saved = getBranding(user);
  const [form, setForm] = useState({
    shopName: user?.shopName || '',
    customInitials: saved.customInitials || '',
    address: saved.address || '',
    phone: saved.phone || '',
    drugLicence: saved.drugLicence || '',
    logoStyle: saved.logoStyle,
    logoPath: saved.logoPath,
    themeColor: saved.themeColor,
  });
  const [picked, setPicked] = useState(null); // picture waiting to be cropped
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const set = (changes) => setForm((f) => ({ ...f, ...changes }));
  const autoInitials = makeInitials(form.shopName || 'Pharmacy');
  const preview = { ...form, shopName: form.shopName.trim() || 'Pharmacy', initials: cleanInitials(form.customInitials) || autoInitials };
  const theme = THEMES[form.themeColor];

  const closeCrop = () => { if (picked) URL.revokeObjectURL(picked.url); setPicked(null); };

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be chosen again
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) { toast.error('Only PNG or JPG photos'); return; }
    if (file.size > MAX_BYTES) { toast.error('The photo is over 2 MB. Choose a smaller one.'); return; }
    try {
      setPicked(await readImage(file));
    } catch (err) {
      toast.error(err.message);
    }
  };

  const upload = async (crop) => {
    setBusy(true);
    try {
      const { logoPath, suggestedColor } = await brandingApi.uploadLogo(user.id, picked.file, crop);
      set({ logoStyle: 'upload', logoPath, themeColor: suggestedColor });
      toast.success(`Logo ready. ${THEMES[suggestedColor].label} matches it best; you can change it below.`);
    } catch (err) {
      toast.error(err.data?.error || 'The logo was not uploaded. Please try again.'); // the earlier logo stays
    } finally {
      setBusy(false);
      closeCrop();
    }
  };

  const save = async (e) => {
    e.preventDefault();
    if (!form.shopName.trim()) { toast.error('Pharmacy name is required'); return; }
    setBusy(true);
    try {
      const { branding } = await brandingApi.update(user.id, form);
      updateUser({ ...user, shopName: branding.shopName, branding, justSignedUp: false });
      toast.success('Pharmacy Branding saved');
      if (setup) navigate('/', { replace: true });
    } catch (err) {
      toast.error(err.message || 'Not saved. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const field = (key, label, max, placeholder) => (
    <div className="form-group">
      <label className="form-label" htmlFor={`b-${key}`}>{label}</label>
      <input id={`b-${key}`} className="form-input" maxLength={max} value={form[key]} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} />
    </div>
  );

  const tile = (key, label, content) => {
    const active = form.logoStyle === key;
    return (
      <button key={key} type="button" role="radio" aria-checked={active} aria-label={`Logo ${label}`} onClick={() => set({ logoStyle: key })}
        style={{ flex: '1 1 110px', maxWidth: 160, padding: 12, borderRadius: 12, cursor: 'pointer', background: active ? theme.tint : 'white', border: `2px solid ${active ? theme.primary : 'var(--gray-200)'}` }}>
        <span style={{ height: 56, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{content}</span>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{label}</span>
      </button>
    );
  };

  return (
    <form onSubmit={save} style={{ maxWidth: 640 }}>
      <h2 style={{ fontSize: 24, fontWeight: 700, marginBottom: 16 }}>{setup ? 'Set Up Your Pharmacy' : 'Pharmacy Branding'}</h2>

      <div data-testid="preview" style={{ background: theme.primary, color: 'white', borderRadius: 12, padding: 16, display: 'flex', alignItems: 'center', gap: 12, minHeight: 80 }}>
        <ShopLogo branding={preview} size={48} />
        <strong style={{ fontSize: 20, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{preview.shopName}</strong>
      </div>
      <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '8px 0 20px' }}>Shown at the top of the app and on every PDF.</p>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-header"><h3>Pharmacy Details</h3></div>
        <div className="card-body">
          {field('shopName', 'Pharmacy Name *', 120, 'Shree Tek Chand Pharma')}
          {field('address', 'Address (optional)', 250, 'Shop no., market, city')}
          {field('phone', 'Phone (optional)', 40, 'Number to print on PDFs')}
          {field('drugLicence', 'Drug Licence No. (optional)', 80, '20B / 21B number')}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-header"><h3>Logo</h3></div>
        <div className="card-body">
          <div className="form-group">
            <label className="form-label" htmlFor="b-initials">Initials (up to 3 letters)</label>
            <input id="b-initials" className="form-input" style={{ maxWidth: 160 }} value={form.customInitials} placeholder={autoInitials} onChange={(e) => set({ customInitials: cleanInitials(e.target.value) })} />
          </div>
          <div role="radiogroup" aria-label="Logo" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
            {READY_LOGOS.map(([key, label]) => tile(key, label, key === 'name'
              ? <strong style={{ color: theme.primary, fontSize: 13, lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{preview.shopName}</strong>
              : <ShopLogo branding={{ ...preview, logoStyle: key }} size={48} />))}
            {form.logoPath && tile('upload', 'My logo', <ShopLogo branding={{ ...preview, logoStyle: 'upload' }} size={52} />)}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={pick} data-testid="logo-file" />
          <button type="button" className="btn btn-secondary" onClick={() => fileRef.current.click()}><Upload size={16} /> {form.logoPath ? 'Change My Logo' : 'Upload My Logo'}</button>
          <span style={{ fontSize: 13, color: 'var(--text-muted)', marginLeft: 12 }}>PNG or JPG, up to 2 MB</span>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-header"><h3>App Colour</h3></div>
        <div className="card-body">
          <div role="radiogroup" aria-label="App colour" style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
            {Object.entries(THEMES).map(([key, t]) => (
              <button key={key} type="button" role="radio" aria-checked={form.themeColor === key} aria-label={`Colour ${t.label}`} onClick={() => set({ themeColor: key })}
                style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: 13, color: 'var(--text-muted)' }}>
                <span style={{ width: 48, height: 48, borderRadius: '50%', background: t.primary, color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 4px' }}>
                  {form.themeColor === key && <Check size={22} />}
                </span>
                {t.label}
              </button>
            ))}
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 12 }}>Expiry and delete colours do not change.</p>
        </div>
      </div>

      <button type="submit" className="btn btn-primary" disabled={busy}><Save size={16} /> Save</button>
      {setup && <button type="button" className="btn btn-ghost" style={{ marginLeft: 8 }} onClick={() => navigate('/', { replace: true })}>Skip for Now</button>}

      {picked && <LogoCropper image={picked} busy={busy} onCancel={closeCrop} onDone={upload} />}
    </form>
  );
}
