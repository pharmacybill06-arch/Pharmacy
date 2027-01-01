/**
 * Pharmacy Branding: the fixed choices and the initials rule.
 * The apps keep their own copies for the live preview: frontend/constants/brandThemes.js and
 * my-react-app/src/constants/brandThemes.js. Keep the three in step.
 */

// White text is readable on every primary/dark. Red, orange and amber are left out on
// purpose: they mean expired, delete and warning in the app.
const THEMES = {
  teal: { primary: '#0F6E56', dark: '#0A5341', tint: '#E7F3EF', border: '#BFDCD3' },
  navy: { primary: '#1E3A6E', dark: '#142850', tint: '#E8EDF6', border: '#C2CEE4' },
  blue: { primary: '#1D5FBF', dark: '#154791', tint: '#E8F0FB', border: '#BFD4F2' },
  green: { primary: '#2F6B1F', dark: '#214D15', tint: '#EBF4E8', border: '#C6DFBF' },
  charcoal: { primary: '#334155', dark: '#1E293B', tint: '#EEF1F5', border: '#CBD5E1' },
};
const DEFAULT_THEME = 'teal';
const LOGO_STYLES = ['circle', 'capsule', 'name', 'upload'];
const DEFAULT_SHOP_NAME = 'Pharmacy';
const MAX_INITIALS = 3;

// Words that say "this is a medicine shop", not which one. "Shree" stays.
const COMMON_WORDS = new Set([
  'pharma', 'pharmacy', 'pharmacies', 'pharmaceutical', 'pharmaceuticals',
  'medical', 'medicals', 'medico', 'medicos', 'medicose', 'medicine', 'medicines',
  'store', 'stores', 'shop', 'hall', 'agency', 'agencies',
  'chemist', 'chemists', 'druggist', 'druggists', 'drug', 'drugs',
  'and', 'the', 'of', 'ms',
  'फार्मा', 'फार्मेसी', 'मेडिकल', 'मेडिकोज', 'मेडिकोस', 'स्टोर', 'स्टोर्स', 'दवाखाना', 'केमिस्ट', 'एंड',
]);

/** First letter of a word. Hindi letters keep their matra and joined letter (श्री). */
function firstLetter(word) {
  const m = /^(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|[^])(?:\u094D[\u0915-\u0939]|[\u0900-\u0903\u093A-\u094C\u0962\u0963])*/.exec(word);
  return m ? m[0].toUpperCase() : '';
}

/** "Shree Tek Chand Pharma" -> "STC" */
function makeInitials(name) {
  const words = String(name || '')
    .replace(/\bM\/s\b\.?/gi, ' ')
    .replace(/['’]/g, '')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
  const own = words.filter((w) => !COMMON_WORDS.has(w.toLowerCase()));
  return (own.length ? own : words).slice(0, MAX_INITIALS).map(firstLetter).join('');
}

/** What the shop typed: letters and digits only, 3 at most. */
function cleanInitials(value) {
  const letters = String(value || '').toUpperCase().match(/[\p{L}\p{N}]\p{M}*/gu) || [];
  return letters.slice(0, MAX_INITIALS).join('');
}

module.exports = {
  THEMES, DEFAULT_THEME, LOGO_STYLES, DEFAULT_SHOP_NAME, MAX_INITIALS, makeInitials, cleanInitials,
};
