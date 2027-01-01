import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  ScrollView,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import PrimaryButton from '@/components/ui/PrimaryButton';
import { useHardwareBack } from '@/components/navigation/tabBar';
import { formatDDMMYYYY } from '@/utils/dateFormat';
import { SkeletonList } from '@/components/ui/Skeleton';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Pending Bills — the convert-to-bill queue.
 *
 * Positioning: this is a record-keeping tool. Every sale is recorded at the counter
 * and billed later when there is time. Batch and quantity are locked at conversion
 * (the stock was already deducted); only prices and customer details are editable.
 */

function formatDate(value) {
  return formatDDMMYYYY(value);
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// ============================================================
// Conversion form — prices + customer only
// ============================================================
function ConvertForm({ sale, onBack, onConfirm, isSaving }) {
  const [customerName, setCustomerName] = useState(sale.customerName || '');
  const [customerPhone, setCustomerPhone] = useState(sale.customerPhone || '');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [prices, setPrices] = useState(() => {
    const seed = {};
    for (const item of sale.items) {
      seed[item.id] = item.pricePerBase != null ? String(item.pricePerBase) : '';
    }
    return seed;
  });

  const total = useMemo(() => {
    return round2(
      sale.items.reduce((sum, item) => {
        const price = parseFloat(prices[item.id]);
        return sum + (Number.isNaN(price) ? 0 : item.quantityBase * price);
      }, 0)
    );
  }, [sale.items, prices]);

  const handleConfirm = useCallback(() => {
    onConfirm(sale.id, {
      customerName: customerName.trim() || null,
      customerPhone: customerPhone.trim() || null,
      invoiceNumber: invoiceNumber.trim() || null,
      items: sale.items.map((item) => ({
        saleItemId: item.id,
        pricePerBase: prices[item.id] === '' ? null : parseFloat(prices[item.id]),
      })),
      totalAmount: total,
    });
  }, [sale, customerName, customerPhone, invoiceNumber, prices, total, onConfirm]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <AppBar title="Create Bill" onBack={onBack} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <ThemedText style={styles.saleDateLine}>
            Sale recorded {formatDate(sale.saleDate)}
          </ThemedText>

          {/* Items — batch/qty locked, price editable */}
          <ThemedText style={styles.sectionTitle}>Items</ThemedText>
          {sale.items.map((item) => (
            <View key={item.id} style={styles.itemCard}>
              <View style={styles.itemHeader}>
                <ThemedText style={styles.itemName}>
                  {item.productName}
                </ThemedText>
                <View style={styles.lockedTag}>
                  <MaterialIcons name="lock" size={16} color={Colors.light.textMuted} />
                  <ThemedText style={styles.lockedTagText}>locked</ThemedText>
                </View>
              </View>
              <ThemedText style={styles.itemMeta}>
                {item.quantityLabel}
                {item.batchNumber ? ` · Batch ${item.batchNumber}` : ''}
              </ThemedText>

              <View style={styles.priceRow}>
                <ThemedText style={styles.priceLabel}>Price per unit</ThemedText>
                <TextInput
                  style={styles.priceInput}
                  value={prices[item.id]}
                  onChangeText={(text) => setPrices((prev) => ({ ...prev, [item.id]: text }))}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={Colors.light.placeholder}
                />
              </View>
            </View>
          ))}

          {/* Customer */}
          <ThemedText style={styles.sectionTitle}>Customer (optional)</ThemedText>
          <ThemedText style={styles.fieldLabel}>Name</ThemedText>
          <TextInput
            style={styles.textInput}
            value={customerName}
            onChangeText={setCustomerName}
            placeholder="Walk-in customer"
            placeholderTextColor={Colors.light.placeholder}
          />
          <ThemedText style={styles.fieldLabel}>Phone</ThemedText>
          <TextInput
            style={styles.textInput}
            value={customerPhone}
            onChangeText={setCustomerPhone}
            keyboardType="phone-pad"
            placeholder="Contact number"
            placeholderTextColor={Colors.light.placeholder}
          />
          <ThemedText style={styles.fieldLabel}>Invoice Number</ThemedText>
          <TextInput
            style={styles.textInput}
            value={invoiceNumber}
            onChangeText={setInvoiceNumber}
            placeholder="Auto if left blank"
            placeholderTextColor={Colors.light.placeholder}
          />
        </ScrollView>

        <View style={styles.saveBar}>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.saveBarLabel}>Bill total</ThemedText>
            <ThemedText style={styles.saveBarTotal}>₹{total.toLocaleString('en-IN')}</ThemedText>
          </View>
          <View style={{ flex: 1 }}>
            <PrimaryButton title="Create Bill" onPress={handleConfirm} loading={isSaving} disabled={isSaving} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ============================================================
// Queue
// ============================================================
export default function PendingBillsScreen({
  pending,
  loading = false,
  isSaving = false,
  onBack,
  onConvert,
  onConvertMany,
}) {
  const [selected, setSelected] = useState({});
  const [converting, setConverting] = useState(null); // sale being priced
  const closeConvert = useCallback(() => setConverting(null), []);
  useHardwareBack(converting ? closeConvert : onBack);

  const sales = pending?.sales || [];
  const selectedIds = useMemo(
    () => Object.keys(selected).filter((id) => selected[id]),
    [selected]
  );

  const toggle = useCallback((id) => {
    setSelected((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const handleConfirmOne = useCallback(async (saleId, data) => {
    await onConvert(saleId, data);
    setConverting(null);
  }, [onConvert]);

  const handleConvertSelected = useCallback(async () => {
    await onConvertMany(selectedIds);
    setSelected({});
  }, [onConvertMany, selectedIds]);

  if (converting) {
    return (
      <ConvertForm
        sale={converting}
        onBack={closeConvert}
        onConfirm={handleConfirmOne}
        isSaving={isSaving}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <AppBar title="Pending Bills" onBack={onBack} />

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.introCard}>
          <MaterialIcons name="schedule" size={20} color={Colors.light.primary} />
          <ThemedText style={styles.introText}>
            Har sale save hai aur stock kam ho chuka hai. Bill jab time mile tab banayein.
          </ThemedText>
        </View>

        {loading && sales.length === 0 ? (
          <SkeletonList rows={5} />
        ) : sales.length === 0 ? (
          <View style={styles.emptyBox}>
            <MaterialIcons name="task-alt" size={48} color={Colors.light.textMuted} />
            <ThemedText style={styles.emptyTitle}>Nothing Pending</ThemedText>
            <ThemedText style={styles.emptySubtitle}>Saari sales ke bill ban chuke hain.</ThemedText>
          </View>
        ) : (
          sales.map((sale) => {
            const isSelected = !!selected[sale.id];
            return (
              <View key={sale.id} style={[styles.saleCard, isSelected && styles.saleCardSelected]}>
                <Pressable style={styles.checkboxArea} onPress={() => toggle(sale.id)} hitSlop={6}>
                  <View style={[styles.checkbox, isSelected && styles.checkboxChecked]}>
                    {isSelected && <MaterialIcons name="check" size={16} color={Colors.light.white} />}
                  </View>
                </Pressable>

                <Pressable style={{ flex: 1 }} onPress={() => setConverting(sale)}>
                  <ThemedText style={styles.saleDate}>{formatDate(sale.saleDate)}</ThemedText>
                  {sale.items.map((item) => (
                    <ThemedText key={item.id} style={styles.saleItemLine}>
                      {item.productName} × {item.quantityLabel}
                      {item.batchNumber ? ` — ${item.batchNumber}` : ''}
                    </ThemedText>
                  ))}
                  {sale.totalAmount != null && (
                    <ThemedText style={styles.saleAmount}>
                      ₹{sale.totalAmount.toLocaleString('en-IN')}
                    </ThemedText>
                  )}
                </Pressable>

                <MaterialIcons name="chevron-right" size={20} color={Colors.light.textMuted} />
              </View>
            );
          })
        )}
      </ScrollView>

      {selectedIds.length > 0 && (
        <View style={styles.saveBar}>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.saveBarLabel}>Selected</ThemedText>
            <ThemedText style={styles.saveBarTotal}>{selectedIds.length}</ThemedText>
          </View>
          <View style={{ flex: 1.4 }}>
            <PrimaryButton
              title="Bill Selected"
              onPress={handleConvertSelected}
              loading={isSaving}
              disabled={isSaving}
            />
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  scrollContent: { padding: 16, paddingBottom: 32 },

  introCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: Colors.light.primaryLight,
    borderRadius: Radius.md, padding: 13, marginBottom: 12,
  },
  introText: { flex: 1, fontSize: FontSize.small, fontWeight: '600', color: Colors.light.primaryDark, },

  saleCard: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.light.card,
    borderRadius: Radius.md, padding: 14, marginBottom: 12, borderWidth: 1.5, borderColor: Colors.light.lightGray,
  },
  saleCardSelected: { borderColor: Colors.light.primary, backgroundColor: Colors.light.primaryLight },
  checkboxArea: { padding: 2 },
  checkbox: {
    width: 22, height: 22, borderRadius: Radius.xs, borderWidth: 2, borderColor: Colors.light.borderStrong,
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: Colors.light.primary, borderColor: Colors.light.primary },
  saleDate: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.textMuted, marginBottom: 4 },
  saleItemLine: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text, },
  saleAmount: { fontSize: FontSize.body, fontWeight: '800', color: Colors.light.text, marginTop: 4 },

  saleDateLine: { fontSize: FontSize.small, color: Colors.light.textMuted, fontWeight: '600', marginBottom: 14 },
  sectionTitle: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, marginBottom: 10, marginTop: 8 },

  itemCard: {
    backgroundColor: Colors.light.card, borderRadius: Radius.md, padding: 14, marginBottom: 12,
    borderWidth: 1, borderColor: Colors.light.lightGray,
  },
  itemHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemName: { flex: 1, fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  lockedTag: {
    flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: Colors.light.lightGray,
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: Radius.sm,
  },
  lockedTagText: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.textMuted, textTransform: 'uppercase' },
  itemMeta: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 3 },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  priceLabel: { flex: 1, fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted },
  priceInput: {
    width: 100, backgroundColor: Colors.light.surface, borderWidth: 1.5, borderColor: Colors.light.border,
    borderRadius: Radius.sm, paddingHorizontal: 12, paddingVertical: 9, fontSize: FontSize.body,
    fontWeight: '700', color: Colors.light.text, textAlign: 'right',
  },

  fieldLabel: {
    fontSize: FontSize.small, fontWeight: '700', color: Colors.light.textMuted, textTransform: 'uppercase',
 marginBottom: 6, marginTop: 8,
  },
  textInput: {
    backgroundColor: Colors.light.card, borderWidth: 1.5, borderColor: Colors.light.border, borderRadius: Radius.sm,
    paddingHorizontal: 13, paddingVertical: 12, fontSize: FontSize.body, color: Colors.light.text,
  },

  saveBar: {
    flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: Colors.light.card,
    paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: Colors.light.border,
  },
  saveBarLabel: { fontSize: FontSize.small, color: Colors.light.textMuted, fontWeight: '600' },
  saveBarTotal: { fontSize: FontSize.heading, fontWeight: '800', color: Colors.light.text },

  loadingBox: { paddingVertical: 48, alignItems: 'center' },
  emptyBox: {
    alignItems: 'center', paddingVertical: 48, gap: 8, backgroundColor: Colors.light.card,
    borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.light.lightGray, borderStyle: 'dashed',
  },
  emptyTitle: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.textMuted },
  emptySubtitle: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center', paddingHorizontal: 24 },
}));
