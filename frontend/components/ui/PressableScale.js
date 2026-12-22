import React, { useCallback } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';

/**
 * Pressable that dims while a finger is on it, so a slow tap still shows it landed.
 *
 * Haptics are opt-in: a tick on every list row gets tiring quickly. Use them on
 * meaningful actions (save, confirm, toggle), not on scrolling through rows.
 *
 *   haptic: false | 'selection' | 'light' | 'medium'
 */
export default function PressableScale({ children, onPress, haptic = false, style, ...rest }) {
  const handlePress = useCallback(
    (e) => {
      if (haptic) {
        // Fire-and-forget: a device without a haptic engine must never block the tap.
        const run =
          haptic === 'selection'
            ? Haptics.selectionAsync()
            : Haptics.impactAsync(
                haptic === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light
              );
        run.catch(() => {});
      }
      onPress?.(e);
    },
    [haptic, onPress]
  );

  return (
    <Pressable
      {...rest}
      onPress={handlePress}
      style={(state) => [typeof style === 'function' ? style(state) : style, state.pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
});
