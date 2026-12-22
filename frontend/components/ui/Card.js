import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Colors, Radius, Spacing } from '@/constants/theme';

/** White card with a thin border and no shadow. */
export default function Card({ children, style, noPadding = false }) {
  return <View style={[styles.card, !noPadding && styles.withPadding, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  withPadding: { padding: Spacing.lg },
});
