import React, { useState } from 'react';
import { View, Pressable, Modal, ScrollView } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import BottomInsetSpacer from '@/components/ui/BottomInsetSpacer';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { capitalize } from '@/constants/units';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * UnitPickerField — label + tappable pill showing the current value, opens a bottom
 * sheet to pick from a fixed option list. Used for Unit 1 (pack) / Unit 2 (base) on the
 * bill-confirm screen and the product form — same fixed 15-unit list in both places.
 */
export default function UnitPickerField({ label, value, options, onChange, placeholder = 'Select' }) {
  const [visible, setVisible] = useState(false);

  return (
    <View style={styles.container}>
      <ThemedText style={styles.label}>{label}</ThemedText>
      <Pressable style={styles.field} onPress={() => setVisible(true)} android_ripple={{ color: Colors.light.primaryLight }}>
        <ThemedText style={[styles.fieldText, !value && styles.fieldTextPlaceholder]}>
          {value ? capitalize(value) : placeholder}
        </ThemedText>
        <MaterialIcons name="expand-more" size={16} color={Colors.light.iconMuted} />
      </Pressable>

      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <Pressable style={styles.overlay} onPress={() => setVisible(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={styles.sheetTitle}>{label}</ThemedText>
            <ScrollView style={{ maxHeight: 320 }}>
              {options.map((opt) => {
                const selected = opt === value;
                return (
                  <Pressable
                    key={opt}
                    style={[styles.optionRow, selected && styles.optionRowSelected]}
                    onPress={() => {
                      onChange(opt);
                      setVisible(false);
                    }}
                  >
                    <ThemedText style={[styles.optionText, selected && styles.optionTextSelected]}>
                      {capitalize(opt)}
                    </ThemedText>
                    {selected && <MaterialIcons name="check" size={20} color={Colors.light.primary} />}
                  </Pressable>
                );
              })}
            </ScrollView>
            <BottomInsetSpacer />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1 },
  label: {
    fontSize: FontSize.small, fontWeight: '700', color: Colors.light.textMuted, textTransform: 'uppercase',
 marginBottom: 6,
  },
  field: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: Colors.light.surface, borderRadius: Radius.sm, paddingHorizontal: 13, paddingVertical: 13,
    borderWidth: 1.5, borderColor: Colors.light.border,
  },
  fieldText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  fieldTextPlaceholder: { color: Colors.light.placeholder, fontWeight: '500' },

  overlay: { flex: 1, backgroundColor: Colors.light.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.light.card, borderTopLeftRadius: Radius.md, borderTopRightRadius: Radius.md,
    padding: 16, paddingBottom: 28,
  },
  sheetTitle: { fontSize: FontSize.heading, fontWeight: '800', color: Colors.light.text, marginBottom: 10 },
  optionRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 13, paddingHorizontal: 8, borderRadius: Radius.sm,
  },
  optionRowSelected: { backgroundColor: Colors.light.primaryLight },
  optionText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.textMuted },
  optionTextSelected: { color: Colors.light.primary, fontWeight: '700' },
}));
