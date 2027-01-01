import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  ScrollView,
  TextInput,
  Pressable,
  RefreshControl,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import { formatDDMMYYYY } from '@/utils/dateFormat';
import { SkeletonList } from '@/components/ui/Skeleton';
import PressableScale from '@/components/ui/PressableScale';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Daily Sale Register
 * One day at a time, plus a cross-date medicine search
 * ("koi bhi day ki medicine dekh sakein").
 */

const SCHEDULE_LABEL = { h1: 'H1', nrx: 'NRX' };

function shiftDate(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function todayLocalIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function formatDayLabel(isoDate) {
  if (isoDate === todayLocalIso()) return 'Today';
  if (isoDate === shiftDate(todayLocalIso(), -1)) return 'Yesterday';
  return formatDDMMYYYY(isoDate);
}

function formatTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

function formatDate(value) {
  return formatDDMMYYYY(value);
}

function StatusChip({ status }) {
  const billed = status === 'billed';
  return (
    <View style={[styles.chip, billed ? styles.chipBilled : styles.chipQuick]}>
      <ThemedText style={[styles.chipText, billed ? styles.chipTextBilled : styles.chipTextQuick]}>
        {billed ? 'Billed' : 'Quick'}
      </ThemedText>
    </View>
  );
}

function SaleCard({ sale, onPress }) {
  return (
    <PressableScale
      style={({ pressed }) => [styles.saleCard, pressed && styles.saleCardPressed]}
      onPress={() => onPress?.(sale)}
    >
      <View style={styles.saleHeader}>
        <ThemedText style={styles.saleTime}>{formatTime(sale.saleDate)}</ThemedText>
        <View style={styles.saleHeaderRight}>
          {sale.hasScheduledItem && (
            <View style={styles.h1Badge}>
              <ThemedText style={styles.h1BadgeText}>H1</ThemedText>
            </View>
          )}
          <StatusChip status={sale.status} />
        </View>
      </View>

      {sale.items.map((item) => (
        <ThemedText key={item.id} style={styles.saleItemLine} numberOfLines={2}>
          {item.productName} × {item.quantityLabel}
          {item.batchNumber ? ` — Batch ${item.batchNumber}` : ''}
        </ThemedText>
      ))}

      <View style={styles.saleFooter}>
        {sale.customerName ? (
          <ThemedText style={styles.saleCustomer}>
            {sale.customerName}
            {sale.doctorName ? ` · Dr. ${sale.doctorName.replace(/^dr\.?\s*/i, '')}` : ''}
          </ThemedText>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {sale.totalAmount != null && (
          <ThemedText style={styles.saleAmount}>
            ₹{sale.totalAmount.toLocaleString('en-IN')}
          </ThemedText>
        )}
      </View>
    </PressableScale>
  );
}

export default function DailySaleRegisterScreen({
  register,
  registerDate,
  searchResults,
  loading = false,
  onBack,
  onChangeDate,
  onSearch,
  onClearSearch,
  onSalePress,
  onSellPress,
  onPendingPress,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const insets = useSafeAreaInsets();

  const summary = register?.summary || {};
  const sales = register?.sales || [];
  const isSearching = !!searchResults;

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await onChangeDate?.(registerDate);
    setRefreshing(false);
  }, [onChangeDate, registerDate]);

  const handleSearchChange = useCallback((text) => {
    setSearchQuery(text);
    if (text.trim().length < 2) {
      onClearSearch?.();
    } else {
      onSearch?.(text);
    }
  }, [onSearch, onClearSearch]);

  const clearSearch = useCallback(() => {
    setSearchQuery('');
    onClearSearch?.();
  }, [onClearSearch]);

  const isToday = registerDate === todayLocalIso();

  const searchSummary = useMemo(() => {
    if (!searchResults?.products?.length) return null;
    return searchResults.products;
  }, [searchResults]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <AppBar title="Daily Sales" onBack={onBack} />

      {/* Cross-date medicine search */}
      <View style={styles.searchWrap}>
        <View style={styles.searchBar}>
          <MaterialIcons name="search" size={20} color={Colors.light.iconMuted} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={handleSearchChange}
            placeholder="Search medicine in all days"
            placeholderTextColor={Colors.light.placeholder}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={clearSearch} hitSlop={8}>
              <MaterialIcons name="cancel" size={20} color={Colors.light.textMuted} />
            </Pressable>
          )}
        </View>
      </View>

      {isSearching ? (
        // ===== Cross-date search results =====
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {!searchSummary && (
            <ThemedText style={styles.emptyHint}>
              No sales found for “{searchResults.query}”.
            </ThemedText>
          )}
          {searchSummary?.map((group) => (
            <View key={group.productId} style={styles.searchGroup}>
              <View style={styles.searchGroupHeader}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.searchGroupTitle}>{group.productName}</ThemedText>
                  <ThemedText style={styles.searchGroupMeta}>
                    {group.saleCount} sale{group.saleCount === 1 ? '' : 's'}
                    {group.firstSoldAt ? ` since ${formatDate(group.firstSoldAt)}` : ''}
                  </ThemedText>
                </View>
                {(group.scheduleFlag === 'h1' || group.scheduleFlag === 'nrx') && (
                  <View style={styles.h1Badge}>
                    <ThemedText style={styles.h1BadgeText}>
                      {SCHEDULE_LABEL[group.scheduleFlag]}
                    </ThemedText>
                  </View>
                )}
              </View>

              {group.sales.map((sale, index) => (
                <Pressable
                  key={`${sale.saleId}-${index}`}
                  style={styles.searchRow}
                  onPress={() => onSalePress?.({ id: sale.saleId, status: sale.status })}
                >
                  <ThemedText style={styles.searchRowDate}>{formatDate(sale.saleDate)}</ThemedText>
                  <ThemedText style={styles.searchRowQty}>{sale.quantityLabel}</ThemedText>
                  <ThemedText style={styles.searchRowBatch}>
                    {sale.batchNumber || '—'}
                  </ThemedText>
                </Pressable>
              ))}
            </View>
          ))}
        </ScrollView>
      ) : (
        // ===== Daily register =====
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        >
          {/* Date picker strip */}
          <View style={styles.dateStrip}>
            <Pressable style={styles.dateArrow} onPress={() => onChangeDate?.(shiftDate(registerDate, -1))}>
              <MaterialIcons name="chevron-left" size={20} color={Colors.light.primary} />
            </Pressable>
            <View style={styles.dateCenter}>
              <ThemedText style={styles.dateLabel}>{formatDayLabel(registerDate)}</ThemedText>
              <ThemedText style={styles.dateSub}>{registerDate}</ThemedText>
            </View>
            <Pressable
              style={[styles.dateArrow, isToday && styles.dateArrowDisabled]}
              onPress={() => !isToday && onChangeDate?.(shiftDate(registerDate, 1))}
              disabled={isToday}
            >
              <MaterialIcons name="chevron-right" size={20} color={isToday ? Colors.light.textMuted : Colors.light.primary} />
            </Pressable>
          </View>

          {/* Summary strip */}
          <View style={styles.summaryStrip}>
            <View style={styles.summaryItem}>
              <ThemedText style={styles.summaryValue}>{summary.totalItems || 0}</ThemedText>
              <ThemedText style={styles.summaryLabel}>Items sold</ThemedText>
            </View>
            <View style={styles.summaryItem}>
              <ThemedText style={styles.summaryValue}>
                ₹{(summary.totalAmount || 0).toLocaleString('en-IN')}
              </ThemedText>
              <ThemedText style={styles.summaryLabel}>Total</ThemedText>
            </View>
            <View style={styles.summaryItem}>
              <ThemedText style={[styles.summaryValue, (summary.unbilledCount || 0) > 0 && styles.summaryValueAmber]}>
                {summary.unbilledCount || 0}
              </ThemedText>
              <ThemedText style={styles.summaryLabel}>Unbilled</ThemedText>
            </View>
          </View>

          {/* Pending-bills shortcut. Framing is deliberate: this is a record-keeping
              tool — every sale recorded now, billed when there is time. */}
          {(summary.unbilledCount || 0) > 0 && (
            <Pressable style={styles.pendingBanner} onPress={onPendingPress}>
              <MaterialIcons name="receipt-long" size={20} color={Colors.light.warning} />
              <ThemedText style={styles.pendingBannerText}>
                {summary.unbilledCount} sale ka bill banna baaki hai
              </ThemedText>
              <MaterialIcons name="chevron-right" size={20} color={Colors.light.warning} />
            </Pressable>
          )}

          {/* Sales list */}
          {loading && sales.length === 0 ? (
            <SkeletonList rows={5} style={{ paddingHorizontal: 0 }} />
          ) : sales.length === 0 ? (
            <View style={styles.emptyBox}>
              <MaterialIcons name="shopping-cart" size={48} color={Colors.light.textMuted} />
              <ThemedText style={styles.emptyTitle}>Koi sale nahi hui</ThemedText>
              <ThemedText style={styles.emptySubtitle}>
                Sale likhne ke liye Sell dabayein.
              </ThemedText>
            </View>
          ) : (
            sales.map((sale) => <SaleCard key={sale.id} sale={sale} onPress={onSalePress} />)
          )}
        </ScrollView>
      )}

      {/* Sell FAB */}
      <Pressable style={[styles.fab, { bottom: 28 + insets.bottom }]} onPress={onSellPress}>
        <MaterialIcons name="add" size={24} color={Colors.light.white} />
        <ThemedText style={styles.fabText}>Sell</ThemedText>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  scrollContent: { padding: 16, paddingBottom: 110 },

  searchWrap: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: Colors.light.card, paddingBottom: 12 },
  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.light.surface,
    paddingHorizontal: 14, borderRadius: Radius.sm, borderWidth: 1.5, borderColor: Colors.light.border,
  },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: FontSize.body, color: Colors.light.text },

  dateStrip: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.light.card,
    borderRadius: Radius.md, padding: 8, marginBottom: 12, borderWidth: 1, borderColor: Colors.light.lightGray,
  },
  dateArrow: {
    width: 40, height: 40, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.light.primaryLight,
  },
  dateArrowDisabled: { backgroundColor: Colors.light.surface },
  dateCenter: { flex: 1, alignItems: 'center' },
  dateLabel: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text },
  dateSub: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 1 },

  summaryStrip: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 16, alignItems: 'center', backgroundColor: Colors.light.card,
    borderRadius: Radius.md, paddingVertical: 14, marginBottom: 12,
    borderWidth: 1, borderColor: Colors.light.lightGray,
  },
  summaryItem: { flexGrow: 1, alignItems: 'center' },
  summaryValue: { fontSize: FontSize.heading, fontWeight: '800', color: Colors.light.text },
  summaryValueAmber: { color: Colors.light.warning },
  summaryLabel: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 2, fontWeight: '600' },

  pendingBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.light.warningLight,
    borderRadius: Radius.md, padding: 13, marginBottom: 12, borderWidth: 1, borderColor: Colors.light.warningBorder,
  },
  pendingBannerText: { flex: 1, fontSize: FontSize.small, fontWeight: '700', color: Colors.light.warning },

  saleCard: {
    backgroundColor: Colors.light.card, borderRadius: Radius.md, padding: 14, marginBottom: 12,
    borderWidth: 1, borderColor: Colors.light.lightGray,
  },
  saleCardPressed: { opacity: 0.85, backgroundColor: Colors.light.surface },
  saleHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  saleHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  saleTime: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.textMuted },
  saleItemLine: { fontSize: FontSize.body, color: Colors.light.text, fontWeight: '600', },
  saleFooter: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginTop: 8, gap: 10,
  },
  saleCustomer: { flex: 1, fontSize: FontSize.small, color: Colors.light.textMuted, fontWeight: '600' },
  saleAmount: { fontSize: FontSize.heading, fontWeight: '800', color: Colors.light.text },

  chip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: Radius.sm },
  chipQuick: { backgroundColor: Colors.light.warningLight },
  chipBilled: { backgroundColor: Colors.light.successLight },
  chipText: { fontSize: FontSize.small, fontWeight: '800', },
  chipTextQuick: { color: Colors.light.warning },
  chipTextBilled: { color: Colors.light.success },

  h1Badge: {
    borderWidth: 1.5, borderColor: Colors.light.danger, borderRadius: Radius.sm,
    paddingHorizontal: 5, paddingVertical: 1,
  },
  h1BadgeText: { fontSize: FontSize.small, fontWeight: '800', color: Colors.light.danger, },

  searchGroup: {
    backgroundColor: Colors.light.card, borderRadius: Radius.sm, padding: 14, marginBottom: 12,
    borderWidth: 1, borderColor: Colors.light.lightGray,
  },
  searchGroupHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 10 },
  searchGroupTitle: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  searchGroupMeta: { fontSize: FontSize.small, color: Colors.light.primary, marginTop: 2, fontWeight: '600' },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9,
    borderTopWidth: 1, borderTopColor: Colors.light.surface,
  },
  searchRowDate: { flex: 1.2, fontSize: FontSize.small, color: Colors.light.textMuted, fontWeight: '600' },
  searchRowQty: { flex: 1, fontSize: FontSize.small, color: Colors.light.text, fontWeight: '700' },
  searchRowBatch: { flex: 1, fontSize: FontSize.small, color: Colors.light.textMuted, textAlign: 'right' },

  loadingBox: { paddingVertical: 48, alignItems: 'center' },
  emptyBox: {
    alignItems: 'center', paddingVertical: 48, gap: 8, backgroundColor: Colors.light.card,
    borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.light.lightGray, borderStyle: 'dashed',
  },
  emptyTitle: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.textMuted },
  emptySubtitle: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center', paddingHorizontal: 24 },
  emptyHint: { textAlign: 'center', color: Colors.light.textMuted, marginTop: 32, fontSize: FontSize.body },

  fab: {
    position: 'absolute', right: 20, bottom: 28, flexDirection: 'row', alignItems: 'center',
    gap: 6, backgroundColor: Colors.light.primary, paddingHorizontal: 22, minHeight: 56, borderRadius: Radius.sm,


  },
  fabText: { fontSize: FontSize.heading, fontWeight: '800', color: Colors.light.white },
}));
