import React, { useState } from 'react';
import { THEMES } from '../constants/brandThemes';
import { getFileUrl } from '../services/api';

/**
 * The shop's logo on a white or coloured background. An uploaded logo that is missing or
 * does not load turns into the initials logo. Nothing for the "name only" style.
 */
export default function ShopLogo({ branding, size = 40 }) {
  const [failedPath, setFailedPath] = useState(null);
  const { logoStyle, logoPath, initials } = branding;
  const theme = THEMES[branding.themeColor] || THEMES.teal;

  if (logoStyle === 'name') return null;
  if (logoStyle === 'upload' && logoPath && failedPath !== logoPath) {
    return (
      <img
        src={getFileUrl(logoPath)}
        alt="Pharmacy logo"
        onError={() => setFailedPath(logoPath)}
        style={{ width: size, height: size, objectFit: 'contain', background: 'white', borderRadius: 8, flexShrink: 0 }}
      />
    );
  }
  const fontSize = size * 0.44 * (Array.from(initials || '').length > 2 ? 0.8 : 1);
  const base = {
    display: 'inline-flex', alignItems: 'center', flexShrink: 0, overflow: 'hidden', boxSizing: 'border-box',
    fontWeight: 800, fontSize, lineHeight: 1, color: 'white', whiteSpace: 'nowrap',
  };
  if (logoStyle === 'capsule') {
    const height = size * 0.8;
    return (
      <span role="img" aria-label="Pharmacy logo" className="print-shop" style={{ ...base, width: size * 1.7, height, borderRadius: height, border: '2px solid white', background: theme.tint }}>
        <span style={{ width: '66%', height: '100%', background: theme.primary, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{initials}</span>
      </span>
    );
  }
  return (
    <span role="img" aria-label="Pharmacy logo" className="print-shop" style={{ ...base, justifyContent: 'center', width: size, height: size, borderRadius: '50%', border: '2px solid white', background: theme.primary }}>{initials}</span>
  );
}
