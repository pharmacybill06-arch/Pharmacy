import React, { createContext, Fragment, useContext } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { setShopTheme } from '@/constants/theme';
import { getBranding } from '@/constants/brandThemes';

const ThemeKeyContext = createContext(null);

/**
 * Puts the logged-in shop's colour in Colors.light before anything below is drawn. With
 * nobody logged in it is Setu's own teal, so one shop's colour never reaches the next login.
 */
export default function ShopThemeProvider({ children }) {
  const { user } = useAuth();
  const key = setShopTheme(getBranding(user).themeColor);
  return <ThemeKeyContext.Provider value={key}>{children}</ThemeKeyContext.Provider>;
}

/**
 * screenLayout for every navigator: draws a screen afresh when the colour changes, so none
 * keeps the old one. Only the screen, never the navigator: remounting a navigator loses the
 * user's place (a login could land back on the login page).
 */
export function themedScreen({ children }) {
  return <ThemedScreen>{children}</ThemedScreen>;
}

function ThemedScreen({ children }) {
  return <Fragment key={useContext(ThemeKeyContext)}>{children}</Fragment>;
}

/** For screens that hold another navigator; that navigator uses themedScreen itself. */
export function plainScreen({ children }) {
  return children;
}
