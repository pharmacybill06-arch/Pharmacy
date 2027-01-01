import React from 'react';
import { ActivityIndicator } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ThemedText } from '@/components/themed-text';
import PressableScale from '@/components/ui/PressableScale';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * The one filled button on a screen: teal, for the main job (save, confirm, record payment).
 * Everything else on the screen is a SecondaryButton (outline). `danger` makes it red, for
 * dialogs whose main job is a delete or reject.
 *
 * While `loading` it shows a spinner in place of the label.
 */
export default function PrimaryButton({
  title,
  onPress,
  icon,
  disabled = false,
  fullWidth = true,
  loading = false,
  danger = false,
  style,
}) {
  const inactive = disabled || loading;
  return (
    <PressableScale
      style={({ pressed }) => [
        styles.button,
        fullWidth && styles.fullWidth,
        pressed && styles.pressed,
        danger && styles.danger,
        disabled && styles.disabled,
        style,
      ]}
      onPress={onPress}
      disabled={inactive}
      haptic={inactive ? false : 'light'}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
    >
      {loading ? (
        <ActivityIndicator color={Colors.light.white} />
      ) : (
        <>
          {icon && <MaterialIcons name={icon} size={20} color={Colors.light.white} />}
          <ThemedText style={styles.text}>{title}</ThemedText>
        </>
      )}
    </PressableScale>
  );
}

const styles = themedStyles(() => ({
  button: {
    minHeight: 48,
    backgroundColor: Colors.light.primary,
    borderRadius: Radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  fullWidth: { width: '100%' },
  pressed: { backgroundColor: Colors.light.primaryDark },
  danger: { backgroundColor: Colors.light.danger },
  disabled: { backgroundColor: Colors.light.primaryDisabled },
  text: { flexShrink: 1, fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.white, textAlign: 'center' },
}));
