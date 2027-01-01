import { Platform, StyleSheet } from 'react-native';
import { DEFAULT_THEME, THEMES } from './brandThemes';

// The open shop's colour (Setu teal until someone logs in). Only components/branding/
// ShopThemeProvider changes it. Screens must take colours from Colors.light, never repeat
// the hex, and never copy a primary colour into a constant outside a component.
let themeKey = DEFAULT_THEME;
const shop = () => THEMES[themeKey];

export function setShopTheme(key) {
  themeKey = Object.hasOwn(THEMES, key) ? key : DEFAULT_THEME;
  return themeKey;
}

/**
 * StyleSheet.create for styles that use a primary colour:
 *   const styles = themedStyles(() => ({ button: { backgroundColor: Colors.light.primary } }));
 * Use `styles.button` as usual; it is built once per shop colour.
 */
export function themedStyles(factory) {
  const built = {};
  return new Proxy({}, {
    get(_, name) {
      if (!built[themeKey]) built[themeKey] = StyleSheet.create(factory());
      return built[themeKey][name];
    },
  });
}

const TEAL_DARK = THEMES.teal.dark;
const AMBER = '#EF9F27'; // small accents only, never behind white text

const tintColorDark = '#fff';

export const Colors = {
  light: {
    text: '#0F172A',
    background: '#fff',
    get tint() { return shop().primary; },
    icon: '#64748B',
    tabIconDefault: '#64748B',
    get tabIconSelected() { return shop().primary; },
    gray: '#64748B',
    // Each status has one text/icon colour, one tint and one border
    danger: '#B91C1C',
    dangerLight: '#FEF2F2',
    dangerBorder: '#FECACA',
    warning: '#92400E',
    warningLight: '#FEF3C7',
    warningBorder: '#FDE68A',
    success: '#047857',
    successLight: '#ECFDF5',
    successBorder: '#A7F3D0',
    info: '#1D4ED8',
    infoLight: '#EFF6FF',
    infoBorder: '#BFDBFE',
    // The shop's colour. Expiry, danger, warning and success above never change with it.
    get primary() { return shop().primary; },
    get primaryLight() { return shop().tint; },
    get primaryDark() { return shop().dark; },
    get primaryBorder() { return shop().border; },
    get primaryDisabled() { return shop().disabled; },
    white: '#fff',
    lightGray: '#F1F5F9',
    border: '#E2E8F0',
    borderStrong: '#CBD5E1',
    black: '#000',
    overlay: 'rgba(15,23,42,0.6)', // behind dialogs and sheets
    onPrimaryMuted: 'rgba(255,255,255,0.8)', // secondary text on teal
    onPrimaryTint: 'rgba(255,255,255,0.18)', // icon box on teal
    card: '#FFFFFF',
    surface: '#F8FAFC',
    accent: AMBER,
    accentLight: '#FEF4E4',
    textMuted: '#475569', // secondary text, readable on white
    placeholder: '#64748B',
    iconMuted: '#94A3B8', // decorative icons only, too light for text
  },
  dark: {
    text: '#F1F5F9',
    background: '#0F172A',
    tint: tintColorDark,
    icon: '#94A3B8',
    tabIconDefault: '#94A3B8',
    tabIconSelected: tintColorDark,
    gray: '#94A3B8',
    warning: '#F59E0B',
    danger: '#EF4444',
    success: '#10B981',
    primary: tintColorDark,
    primaryLight: '#1E293B',
    primaryDark: TEAL_DARK,
    white: '#0F172A',
    lightGray: '#1E293B',
    border: '#334155',
    card: '#1E293B',
    surface: '#0F172A',
    accent: AMBER,
    accentLight: '#1E293B',
  },
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

/** Corners: cards 12, buttons, inputs and labels 8. Checkboxes and thin bars 4. */
export const Radius = {
  xs: 4,
  sm: 8,
  md: 12,
};

/** The only text sizes in the app. Big amounts and totals use title. */
export const FontSize = {
  title: 20,
  heading: 16,
  body: 14,
  small: 12,
};

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
