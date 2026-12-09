/**
 * Purchase Return helpers shared by the return screens.
 * Kept byte-identical with my-react-app/src/utils/purchaseReturn.js.
 */

export const RETURN_REASONS = [
  { value: 'NEAR_EXPIRY', label: 'Near expiry' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'NON_MOVING', label: 'Non-moving' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'WRONG_ITEM', label: 'Wrong item' },
  { value: 'EXCESS', label: 'Excess' },
  { value: 'RATE_DIFF', label: 'Rate difference' },
  { value: 'RECALL', label: 'Recall' },
  { value: 'OTHER', label: 'Other' },
];

export function reasonLabel(value) {
  return RETURN_REASONS.find((r) => r.value === value)?.label || value || '—';
}

export const RETURN_STATUS = {
  PENDING: { label: 'Pending', variant: 'warning' },
  CREDITED: { label: 'Credited', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'danger' },
};

export function round3(n) {
  return Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/** packs + loose (both optional) -> base units. */
export function toBaseQty(packs, loose, packSize = 1) {
  const p = parseFloat(packs) || 0;
  const l = parseFloat(loose) || 0;
  return round3(p * (packSize || 1) + l);
}

/** Expected credit for a line: packs-equivalent x purchase rate per pack. */
export function lineValue(qtyBase, packSize, purchaseRate) {
  if (!purchaseRate) return 0;
  return round2((qtyBase / (packSize || 1)) * purchaseRate);
}

export function formatQty(qtyBase, { packSize = 1, packLabel = 'pack', baseUnit = 'unit' } = {}) {
  const q = round3(qtyBase || 0);
  const plural = (n, w) => `${n} ${w}${Math.abs(n) === 1 ? '' : 's'}`;
  if (!packSize || packSize <= 1) return plural(q, baseUnit);
  const packs = Math.floor(q / packSize);
  const loose = round3(q - packs * packSize);
  if (packs === 0) return plural(loose, baseUnit);
  if (loose === 0) return plural(packs, packLabel);
  return `${plural(packs, packLabel)} + ${plural(loose, baseUnit)}`;
}

export function rupees(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
