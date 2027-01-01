import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { APP_NAME } from '../constants/brand';
import { THEMES, getBranding } from '../constants/brandThemes';
import { brandingApi } from '../services/api';
import ShopLogo from './ShopLogo';

/**
 * The shop's name, logo and details on top of a printed page; not shown on screen.
 * `at`: when the bill was made. An old bill prints with the name the shop had then.
 */
export function PrintLetterhead({ at }) {
  const { user } = useAuth();
  const [then, setThen] = useState(null);

  useEffect(() => {
    if (!user?.id || !at) return undefined;
    let open = true;
    setThen(null);
    brandingApi.get(user.id, at).then((r) => open && setThen(r.branding)).catch(() => {});
    return () => { open = false; };
  }, [user?.id, at]);

  const b = then || getBranding(user);
  const contact = [b.phone && `Phone: ${b.phone}`, b.drugLicence && `Drug Licence: ${b.drugLicence}`].filter(Boolean).join('  |  ');
  const color = (THEMES[b.themeColor] || THEMES.teal).primary;
  return (
    <div className="print-only print-shop" data-testid="letterhead" style={{ borderBottom: `2px solid ${color}`, paddingBottom: 10, marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <ShopLogo branding={b} size={56} />
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.2, color }}>{b.shopName}</div>
          {b.address && <div style={{ fontSize: 12 }}>{b.address}</div>}
          {contact && <div style={{ fontSize: 12 }}>{contact}</div>}
        </div>
      </div>
    </div>
  );
}

export function PrintFooter() {
  return <div className="print-only" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 24 }}>Powered by {APP_NAME}</div>;
}
