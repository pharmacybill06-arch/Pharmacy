import { useCallback } from 'react';
import { StatusBar } from 'react-native';
import { useFocusEffect } from 'expo-router';

/**
 * Colour of the clock and battery icons while the current screen is open:
 * 'light' on teal headers, 'dark' on white ones.
 * Every screen must ask on focus: tabs and stacked screens stay mounted, so a <StatusBar>
 * left in one of them would keep its colour on the next screen (white icons on a white bar).
 */
export function useStatusBar(style) {
  useFocusEffect(
    useCallback(() => {
      StatusBar.setBarStyle(style === 'light' ? 'light-content' : 'dark-content');
    }, [style])
  );
}
