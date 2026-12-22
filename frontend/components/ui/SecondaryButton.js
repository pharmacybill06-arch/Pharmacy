import React from 'react';
import { StyleSheet } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ThemedText } from '@/components/themed-text';
import PressableScale from '@/components/ui/PressableScale';
import { Colors, FontSize, Radius } from '@/constants/theme';

/** Outline button for every action that is not the screen's main one. Pass red colours for delete. */
export default function SecondaryButton({
  title,
  onPress,
  icon,
  disabled = false,
  fullWidth = true,
  borderColor = Colors.light.borderStrong,
  textColor = Colors.light.text,
  style,
}) {
  return (
    <PressableScale
      style={[styles.button, { borderColor }, fullWidth && styles.fullWidth, disabled && styles.disabled, style]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
    >
      {icon && <MaterialIcons name={icon} size={20} color={textColor} />}
      <ThemedText style={[styles.text, { color: textColor }]}>{title}</ThemedText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    backgroundColor: Colors.light.card,
    borderRadius: Radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  fullWidth: { width: '100%' },
  disabled: { opacity: 0.4 },
  text: { flexShrink: 1, fontSize: FontSize.heading, fontWeight: '600', textAlign: 'center' },
});
