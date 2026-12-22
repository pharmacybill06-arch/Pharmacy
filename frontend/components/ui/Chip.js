import React from 'react';
import { View, StyleSheet } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { Colors, FontSize, Radius } from '@/constants/theme';

/**
 * Chip Component
 * Small pill-shaped label with customizable colors
 */
export default function Chip({ label, variant = 'default', icon }) {
  const variantStyles = {
    default: { bg: Colors.light.lightGray, text: Colors.light.textMuted, border: Colors.light.border },
    credit: { bg: Colors.light.warningLight, text: Colors.light.warning, border: Colors.light.warningBorder },
    cash: { bg: Colors.light.successLight, text: Colors.light.success, border: Colors.light.successBorder },
    primary: { bg: Colors.light.primaryLight, text: Colors.light.primary, border: Colors.light.primaryBorder },
    warning: { bg: Colors.light.warningLight, text: Colors.light.warning, border: Colors.light.warningBorder },
    success: { bg: Colors.light.successLight, text: Colors.light.success, border: Colors.light.successBorder },
    danger: { bg: Colors.light.dangerLight, text: Colors.light.danger, border: Colors.light.dangerBorder },
  };

  const colors = variantStyles[variant] || variantStyles.default;

  return (
    <View style={[styles.chip, { backgroundColor: colors.bg, borderColor: colors.border }]}>
      <ThemedText style={[styles.text, { color: colors.text }]}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  text: {
    fontSize: FontSize.small,
    fontWeight: '600',
  },
});
