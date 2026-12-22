import React, { useCallback, useLayoutEffect } from 'react';
import { BackHandler, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomTabBar } from '@react-navigation/bottom-tabs';
import { useFocusEffect, useNavigation } from 'expo-router';
import { Colors } from '@/constants/theme';

const ICON_SIZE = 24;
const LABEL_SIZE = 12;
const LABEL_LINE_HEIGHT = 16;
// Five labels share a 320dp wide screen, so "Products" stops fitting beyond this
const MAX_LABEL_SCALE = 1.15;

/** Bottom bar style: grows with the phone's font size and clears the gesture area. */
export function useTabBarStyle() {
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const labelHeight = Math.ceil(LABEL_LINE_HEIGHT * Math.min(Math.max(fontScale, 1), MAX_LABEL_SCALE));

  return {
    height: ICON_SIZE + labelHeight + 20 + insets.bottom,
    paddingTop: 4,
    paddingBottom: insets.bottom,
    backgroundColor: Colors.light.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    elevation: 0,
  };
}

/** The standard bar, or nothing while the open tab has asked for it to be hidden. */
export function SetuTabBar(props) {
  const activeRoute = props.state.routes[props.state.index];
  if (props.descriptors[activeRoute.key].options.tabBarHidden) return null;
  return <BottomTabBar {...props} />;
}

export function TabLabel({ color, focused, children }) {
  return (
    <Text
      numberOfLines={1}
      maxFontSizeMultiplier={MAX_LABEL_SCALE}
      style={[styles.label, { color }, focused && styles.labelFocused]}
    >
      {children}
    </Text>
  );
}

/**
 * Hide the bottom bar while data is being entered (bill form, sale entry, camera),
 * so a stray tap can't take the user away from a half-filled form.
 * Call from a screen that sits directly in the bottom bar.
 */
export function useHideTabBar(hidden) {
  const navigation = useNavigation();

  useLayoutEffect(() => {
    navigation.setOptions({ tabBarHidden: hidden });
  }, [navigation, hidden]);
}

/**
 * Android back button/gesture for views a screen swaps in place (camera, form, detail).
 * Without this, back would leave the whole screen instead of closing the current view.
 * Pass null when there is nothing to close, so back keeps its normal behaviour.
 */
export function useHardwareBack(onBack) {
  useFocusEffect(
    useCallback(() => {
      if (!onBack) return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack();
        return true;
      });
      return () => subscription.remove();
    }, [onBack])
  );
}

export { ICON_SIZE as TAB_ICON_SIZE };

const styles = StyleSheet.create({
  label: { fontSize: LABEL_SIZE, lineHeight: LABEL_LINE_HEIGHT, fontWeight: '500', textAlign: 'center' },
  labelFocused: { fontWeight: '700' },
});
