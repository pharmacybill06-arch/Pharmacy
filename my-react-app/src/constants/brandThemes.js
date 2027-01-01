// Pharmacy Branding: fixed colours, logo styles and the initials rule, for the live preview.
// The server decides in the end: keep in step with backend/src/config/branding.js and
// frontend/constants/brandThemes.js (frontend/test/brandThemes.test.mjs compares them).

// White text is readable on every primary. No red, orange or amber: those mean expired,
// delete and warning in the app.
export const THEMES = {
  teal: { label: 'Teal', primary: '#0F6E56', dark: '#0A5341', tint: '#E7F3EF', border: '#BFDCD3', disabled: '#8DB8AB' },
  navy: { label: 'Navy', primary: '#1E3A6E', dark: '#142850', tint: '#E8EDF6', border: '#C2CEE4', disabled: '#93A3BF' },
  blue: { label: 'Blue', primary: '#1D5FBF', dark: '#154791', tint: '#E8F0FB', border: '#BFD4F2', disabled: '#94B5E2' },
  green: { label: 'Green', primary: '#2F6B1F', dark: '#214D15', tint: '#EBF4E8', border: '#C6DFBF', disabled: '#9BB894' },
  charcoal: { label: 'Charcoal', primary: '#334155', dark: '#1E293B', tint: '#EEF1F5', border: '#CBD5E1', disabled: '#9AA4B2' },
};
export const DEFAULT_THEME = 'teal';
export const DEFAULT_SHOP_NAME = 'Pharmacy';
export const MAX_INITIALS = 3;

const COMMON_WORDS = [
  'pharma', 'pharmacy', 'pharmacies', 'pharmaceutical', 'pharmaceuticals',
  'medical', 'medicals', 'medico', 'medicos', 'medicose', 'medicine', 'medicines',
  'store', 'stores', 'shop', 'hall', 'agency', 'agencies',
  'chemist', 'chemists', 'druggist', 'druggists', 'drug', 'drugs',
  'and', 'the', 'of', 'ms',
  'फार्मा', 'फार्मेसी', 'मेडिकल', 'मेडिकोज', 'मेडिकोस', 'स्टोर', 'स्टोर्स', 'दवाखाना', 'केमिस्ट', 'एंड',
];
// No \p{L} here: not every phone's JavaScript engine has it
const SEPARATORS = /[\s!-/:-@[-`{-~\u2010-\u2027]+/;

function firstLetter(word) {
  const m = /^(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|[^])(?:\u094D[\u0915-\u0939]|[\u0900-\u0903\u093A-\u094C\u0962\u0963])*/.exec(word);
  return m ? m[0].toUpperCase() : '';
}

/** "Shree Tek Chand Pharma" -> "STC" */
export function makeInitials(name) {
  const words = String(name || '').replace(/\bM\/s\b\.?/gi, ' ').replace(/['’]/g, '').split(SEPARATORS).filter(Boolean);
  const own = words.filter((w) => !COMMON_WORDS.includes(w.toLowerCase()));
  return (own.length ? own : words).slice(0, MAX_INITIALS).map(firstLetter).join('');
}

/** What the user typed: letters and digits, 3 at most. */
export function cleanInitials(value) {
  const letters = String(value || '').toUpperCase().split(SEPARATORS).join('').match(/[^](?:[\u0900-\u0903\u093A-\u094D\u0962\u0963])*/g) || [];
  return letters.slice(0, MAX_INITIALS).join('');
}

/** The shop's branding from the logged-in user. Always usable, even with nothing set. */
export function getBranding(user) {
  if (user?.branding) return user.branding;
  const shopName = (user?.shopName || '').trim() || DEFAULT_SHOP_NAME;
  return { shopName, initials: makeInitials(shopName), logoStyle: 'circle', logoPath: null, themeColor: DEFAULT_THEME };
}
