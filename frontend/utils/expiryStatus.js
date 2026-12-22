/**
 * One colour rule for batch expiry, used by every screen that shows it.
 * Keep in step with the web copy: my-react-app/src/utils/expiryStatus.js
 *
 *   text / bg  a pill or tile (text sits on bg)
 *   accent     text or a stripe with no background of its own
 *
 * Not for patient refills: those have their own days rule.
 */
export const EXPIRY_COLORS = {
  expired: { text: '#FFFFFF', bg: '#B91C1C', accent: '#B91C1C' },
  within30: { text: '#B91C1C', bg: '#FEF2F2', accent: '#B91C1C' },
  within90: { text: '#92400E', bg: '#FEF3C7', accent: '#92400E' },
  later: { text: '#475569', bg: '#F1F5F9', accent: '#475569' },
  noDate: { text: '#475569', bg: '#F1F5F9', accent: '#475569' },
};

export const NO_DATE_LABEL = 'No date';

/** @param days whole days until expiry: negative = expired, 0 = expires today, null = no date */
export function getExpiryColors(days) {
  if (days == null || Number.isNaN(days)) return EXPIRY_COLORS.noDate;
  if (days < 0) return EXPIRY_COLORS.expired;
  if (days <= 30) return EXPIRY_COLORS.within30;
  if (days <= 90) return EXPIRY_COLORS.within90;
  return EXPIRY_COLORS.later;
}
