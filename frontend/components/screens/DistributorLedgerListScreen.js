import React, { useCallback } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  RefreshControl,
  Pressable,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import { formatDDMMYYYY } from '@/utils/dateFormat';
import { SkeletonList } from '@/components/ui/Skeleton';
import PressableScale from '@/components/ui/PressableScale';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

function formatAmount(amount) {
  const n = parseFloat(amount) || 0;
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function formatDate(dateString) {
  if (!dateString) return 'No payments yet';
  return formatDDMMYYYY(dateString);
}

/**
 * Distributor Row — Screen A
 */
const DistributorLedgerRow = React.memo(({ item, onPress }) => (
  <PressableScale
    onPress={() => onPress?.(item)}
    style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
  >
    <View style={styles.avatar}>
      <ThemedText style={styles.avatarText}>{(item.name || 'D').charAt(0).toUpperCase()}</ThemedText>
    </View>

    <View style={styles.rowMain}>
      <View style={styles.rowNameLine}>
        <ThemedText style={styles.rowName}>{item.name}</ThemedText>
        {item.overdue > 0 && (
          <View style={styles.overdueBadge}>
            <ThemedText style={styles.overdueBadgeText}>Overdue</ThemedText>
          </View>
        )}
      </View>
      <ThemedText style={styles.rowMeta}>
        Last payment: {formatDate(item.lastPaymentDate)}
      </ThemedText>
    </View>

    <View style={styles.rowRight}>
      <ThemedText style={[styles.rowOutstanding, item.outstanding <= 0 && styles.rowOutstandingZero]}>
        {formatAmount(item.outstanding)}
      </ThemedText>
      {item.overdue > 0 && (
        <ThemedText style={styles.rowOverdue}>{formatAmount(item.overdue)} overdue</ThemedText>
      )}
    </View>
  </PressableScale>
));
DistributorLedgerRow.displayName = 'DistributorLedgerRow';

/**
 * Screen A — Distributor Payments List
 */
export default function DistributorLedgerListScreen({
  distributors = [],
  totalOutstanding = 0,
  totalOverdue = 0,
  onBack,
  onDistributorPress,
  onRecordPayment,
  onScanScreenshot,
  loading = false,
  refreshing = false,
  onRefresh,
}) {
  const insets = useSafeAreaInsets();
  const renderItem = useCallback(({ item }) => (
    <DistributorLedgerRow item={item} onPress={onDistributorPress} />
  ), [onDistributorPress]);

  const keyExtractor = useCallback((item) => item.id, []);

  const ListHeader = () => (
    <Card style={styles.summaryCard}>
      <View style={styles.summaryRow}>
        <View style={styles.summaryBox}>
          <ThemedText style={styles.summaryValue}>{formatAmount(totalOutstanding)}</ThemedText>
          <ThemedText style={styles.summaryLabel}>Total Outstanding</ThemedText>
        </View>
        <View style={styles.summaryBox}>
          <ThemedText style={[styles.summaryValue, styles.summaryValueRed]}>{formatAmount(totalOverdue)}</ThemedText>
          <ThemedText style={styles.summaryLabel}>Total Overdue</ThemedText>
        </View>
      </View>
    </Card>
  );

  const ListEmpty = () => (
    <View style={styles.emptyContainer}>
      <MaterialIcons name="account-balance-wallet" size={48} color={Colors.light.iconMuted} />
      <ThemedText style={styles.emptyTitle}>No Dues Yet</ThemedText>
      <ThemedText style={styles.emptySubtitle}>
        Distributor ke bill jodne par unka baaki yahan dikhega.
      </ThemedText>
    </View>
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar
          title="Distributor Payments"
          onBack={onBack}
          rightIcon="add-circle-outline"
          onRightPress={onRecordPayment}
        />

        <FlatList
          data={distributors}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          ListHeaderComponent={ListHeader}
          ListEmptyComponent={loading ? <SkeletonList rows={6} /> : ListEmpty}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[Colors.light.primary]} tintColor={Colors.light.primary} />
          }
        />

        {onScanScreenshot && (
          <Pressable
            style={({ pressed }) => [styles.scanFab, { bottom: 24 + insets.bottom }, pressed && { backgroundColor: Colors.light.primaryDark }]}
            onPress={onScanScreenshot}
            accessibilityLabel="Scan UPI payment screenshot"
          >
            <MaterialIcons name="document-scanner" size={20} color={Colors.light.white} />
            <ThemedText style={styles.scanFabText}>Scan UPI Screenshot</ThemedText>
          </Pressable>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  safeArea: { flex: 1 },
  listContent: { padding: 16, paddingBottom: 96 },
  scanFab: {
    position: 'absolute', right: 16, bottom: 24, flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Colors.light.primary, borderRadius: Radius.sm, paddingHorizontal: 18, paddingVertical: 14,

  },
  scanFabText: { color: Colors.light.white, fontWeight: '700', fontSize: FontSize.body },

  summaryCard: { padding: 20, marginBottom: 12 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, alignItems: 'center' },
  summaryBox: { flexGrow: 1, alignItems: 'center' },
  summaryValue: { fontSize: FontSize.title, fontWeight: '700', color: Colors.light.text },
  summaryValueRed: { color: Colors.light.danger },
  summaryLabel: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 4, textAlign: 'center' },

  row: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 14,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  rowPressed: { opacity: 0.7 },
  avatar: {
    width: 44, height: 44, borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryLight, justifyContent: 'center', alignItems: 'center',
    borderWidth: 1, borderColor: Colors.light.primaryBorder, marginRight: 12,
  },
  avatarText: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.primary },
  rowMain: { flex: 1, marginRight: 8 },
  rowNameLine: { alignItems: 'flex-start', gap: 4 },
  rowName: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text, flexShrink: 1 },
  rowMeta: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 3 },
  overdueBadge: { backgroundColor: Colors.light.dangerLight, borderRadius: Radius.sm, paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1, borderColor: Colors.light.dangerBorder },
  overdueBadgeText: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.danger, textTransform: 'uppercase', },
  rowRight: { alignItems: 'flex-end', maxWidth: '42%' },
  rowOutstanding: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text },
  rowOutstandingZero: { color: Colors.light.textMuted },
  rowOverdue: { fontSize: FontSize.small, textAlign: 'right', color: Colors.light.danger, marginTop: 3, fontWeight: '600' },

  emptyContainer: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 32 },
  emptyTitle: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, marginTop: 16 },
  emptySubtitle: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center', marginTop: 8, },

  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
  },
}));
