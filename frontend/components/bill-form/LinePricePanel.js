import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ThemedText } from '@/components/themed-text';
import { Colors, FontSize, Radius } from '@/constants/theme';
import { costSummary, mrpWarning, rateSummary, toNum } from '@/utils/linePrice';

const FIELDS = [
  { key: 'mrp', label: 'MRP' },
  { key: 'rate', label: 'Rate' },
  { key: 'discountPercent', label: 'Disc %' },
  { key: 'schemePercent', label: 'Scheme %' },
  { key: 'gstPercent', label: 'GST %' },
  { key: 'lineAmount', label: 'Amount' },
];

// Screen padding + card padding + borders around the items table
const SIDE_SPACE = 66;

/**
 * Prices of one scanned line, under its row: MRP, rate and net rate in one line, and the
 * six numbers to edit when opened. A line that fails the check opens by itself and says
 * what does not match. It never blocks saving.
 *
 * Yellow is the fixed warning colour, not the shop theme.
 */
export default function LinePricePanel({ item, check, previousMrp, excludeGst, amountBasis, onChange }) {
  const { width } = useWindowDimensions();
  // null = not touched: failed lines are open, the rest closed
  const [toggled, setToggled] = useState(null);
  const failed = check.status === 'fail';
  const empty = check.status === 'empty';
  const open = toggled ?? failed;

  const price = item.linePrice || {};
  const line = { ...price, quantity: item.quantity, freeQuantity: item.freeQuantity, amountBasis };
  const mrp = toNum(price.mrp);
  const warning = mrpWarning(price.mrp, previousMrp);
  const summary = empty
    ? 'Price bharein'
    : rateSummary(line, { excludeGst });
  // What the whole line costs, after discount and GST
  const details = [costSummary(line), mrp === null ? '' : `MRP ₹${Number.isInteger(mrp) ? mrp : mrp.toFixed(2)}`]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={[styles.panel, { width: Math.min(width - SIDE_SPACE, 520) }, failed && styles.panelFailed]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${item.name || 'Item'} ke price`}
        style={styles.summaryRow}
        onPress={() => setToggled(!open)}
      >
        {!empty && (
          <MaterialIcons
            name={failed ? 'warning-amber' : 'check-circle'}
            size={16}
            color={failed ? Colors.light.warning : Colors.light.success}
          />
        )}
        <View style={styles.summary}>
          <ThemedText style={styles.summaryText}>{summary}</ThemedText>
          {details ? <ThemedText style={styles.detailsText}>{details}</ThemedText> : null}
        </View>
        <MaterialIcons name={open ? 'expand-less' : 'expand-more'} size={20} color={Colors.light.icon} />
      </Pressable>

      {check.reasons.map((reason) => (
        <ThemedText key={reason.code} style={styles.reason}>{reason.text}</ThemedText>
      ))}
      {warning ? <ThemedText style={styles.reason}>{warning}</ThemedText> : null}

      {open && (
        <View style={styles.fields}>
          {FIELDS.map((field) => (
            <View key={field.key} style={styles.field}>
              <ThemedText style={styles.label}>{field.label}</ThemedText>
              <TextInput
                accessibilityLabel={field.label}
                style={styles.input}
                value={price[field.key] == null ? '' : String(price[field.key])}
                onChangeText={(text) => {
                  setToggled(true); // stays open when the line turns right while typing
                  onChange(field.key, text);
                }}
                placeholder="-"
                placeholderTextColor={Colors.light.placeholder}
                keyboardType="decimal-pad"
                selectTextOnFocus
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    paddingHorizontal: 12,
    paddingBottom: 8,
    backgroundColor: Colors.light.card,
  },
  panelFailed: {
    backgroundColor: Colors.light.warningLight,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
  },
  summary: {
    flex: 1,
  },
  summaryText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.text,
  },
  detailsText: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
  },
  reason: {
    fontSize: FontSize.small,
    color: Colors.light.warning,
    marginBottom: 4,
  },
  fields: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 4,
  },
  field: {
    flexBasis: '30%',
    flexGrow: 1,
  },
  label: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginBottom: 4,
  },
  input: {
    minHeight: 40,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.card,
    color: Colors.light.text,
    fontSize: FontSize.body,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
});
