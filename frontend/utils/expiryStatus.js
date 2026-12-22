import { Colors } from '@/constants/theme';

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
  expired: { text: Colors.light.white, bg: Colors.light.danger, accent: Colors.light.danger },
  within30: { text: Colors.light.danger, bg: Colors.light.dangerLight, accent: Colors.light.danger },
  within90: { text: Colors.light.warning, bg: Colors.light.warningLight, accent: Colors.light.warning },
  later: { text: Colors.light.textMuted, bg: Colors.light.lightGray, accent: Colors.light.textMuted },
  noDate: { text: Colors.light.textMuted, bg: Colors.light.lightGray, accent: Colors.light.textMuted },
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
