import React, { createContext, useContext } from 'react';
import { Stack } from 'expo-router';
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

/** The app's screens, drawn afresh when the colour changes so no screen keeps the old one. */
export function ThemedStack(props) {
  return <Stack key={useContext(ThemeKeyContext)} {...props} />;
}
ThemedStack.Screen = Stack.Screen;
