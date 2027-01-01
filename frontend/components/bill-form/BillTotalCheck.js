import React from 'react';
import { StyleSheet, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ThemedText } from '@/components/themed-text';
import { Colors, FontSize, Radius } from '@/constants/theme';
import { checkBillTotal, withAmountBasis } from '@/utils/linePrice';

const LOOK = {
  blank: { icon: 'info-outline', color: Colors.light.textMuted, background: Colors.light.lightGray },
  match: { icon: 'check-circle', color: Colors.light.success, background: Colors.light.successLight },
  diff: { icon: 'warning-amber', color: Colors.light.warning, background: Colors.light.warningLight },
};

/** The total the user typed against the sum of the lines. Information only. */
export default function BillTotalCheck({ items, total }) {
  const lines = withAmountBasis((items || []).map((item) => ({ ...item.linePrice, quantity: item.quantity })));
  const check = checkBillTotal(lines, total);
  const look = LOOK[check.state];
  if (!look) return null;
  return (
    <View style={[styles.box, { backgroundColor: look.background }]}>
      <MaterialIcons name={look.icon} size={16} color={look.color} />
      <ThemedText style={[styles.text, { color: look.color }]}>{check.text}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 8,
  },
  text: {
    flex: 1,
    fontSize: FontSize.small,
    fontWeight: '600',
  },
});
