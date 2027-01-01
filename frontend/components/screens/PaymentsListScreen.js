import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  Pressable,
  ActivityIndicator,
  Alert,
  TextInput,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import ListFooterLoader from '@/components/ui/ListFooterLoader';
import PrimaryButton from '@/components/ui/PrimaryButton';
import { getPaymentAppName, formatPaymentAmount } from '@/utils/paymentParser';
import { formatDDMMYYYY } from '@/utils/dateFormat';
import { SkeletonList } from '@/components/ui/Skeleton';
import PressableScale from '@/components/ui/PressableScale';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Payment App Badge
 */
const AppBadge = ({ app }) => {
  const colors = {
    google_pay: { bg: Colors.light.successLight, text: Colors.light.success, border: Colors.light.successBorder },
    phonepe: { bg: Colors.light.border, text: Colors.light.info, border: Colors.light.infoBorder },
    paytm: { bg: Colors.light.infoLight, text: Colors.light.info, border: Colors.light.infoBorder },
    bhim: { bg: Colors.light.warningLight, text: Colors.light.warning, border: Colors.light.warningBorder },
    amazon_pay: { bg: Colors.light.warningLight, text: Colors.light.warning, border: Colors.light.warningBorder },
    default: { bg: Colors.light.lightGray, text: Colors.light.textMuted, border: Colors.light.borderStrong },
  };
  const c = colors[app] || colors.default;

  return (
    <View style={[styles.appBadge, { backgroundColor: c.bg, borderColor: c.border }]}>
      <ThemedText style={[styles.appBadgeText, { color: c.text }]}>
        {getPaymentAppName(app)}
      </ThemedText>
    </View>
  );
};

/**
 * Payment Row Component
 */
const PaymentRow = React.memo(({ item, onPress, onDelete }) => {
  const formatDate = (dateString) => {
    if (!dateString) return 'No Date';
    return formatDDMMYYYY(dateString);
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'success': return Colors.light.success;
      case 'failed': return Colors.light.danger;
      case 'pending': return Colors.light.warning;
      default: return Colors.light.icon;
    }
  };

  const handleLongPress = () => {
    Alert.alert(
      'Delete Payment',
      `${formatPaymentAmount(item.amount)} ka payment delete karein?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => onDelete?.(item.id) },
      ]
    );
  };

  return (
    <PressableScale
      onPress={() => onPress?.(item)}
      onLongPress={handleLongPress}
      style={({ pressed }) => [
        styles.paymentRow,
        pressed && styles.paymentRowPressed,
      ]}
    >
      <View style={styles.paymentRowLeft}>
        <View style={[styles.statusDot, { backgroundColor: getStatusColor(item.paymentStatus) }]} />
        <View style={styles.paymentRowInfo}>
          <ThemedText style={styles.paymentPayee}>
            {item.distributor?.name || item.payeeName || 'Unknown Payee'}
          </ThemedText>
          <View style={styles.paymentMeta}>
            <ThemedText style={styles.paymentDate}>
              {formatDate(item.paymentDate)}
            </ThemedText>
            {item.transactionId && (
              <ThemedText style={styles.paymentTxnId}>
                • ID: {item.transactionId.substring(0, 12)}{item.transactionId.length > 12 ? '...' : ''}
              </ThemedText>
            )}
          </View>
        </View>
      </View>
      <View style={styles.paymentRowRight}>
        <ThemedText style={styles.paymentAmount}>
          {formatPaymentAmount(item.amount)}
        </ThemedText>
        {item.paymentApp && <AppBadge app={item.paymentApp} />}
      </View>
    </PressableScale>
  );
});

PaymentRow.displayName = 'PaymentRow';

/**
 * Stats Card Component
 */
const StatsCard = ({ stats }) => {
  if (!stats) return null;

  return (
    <Card style={styles.statsCard}>
      <View style={styles.statsRow}>
        <View style={styles.statBox}>
          <ThemedText style={styles.statValue}>
            {formatPaymentAmount(stats.totalPaid)}
          </ThemedText>
          <ThemedText style={styles.statLabel}>Total Paid</ThemedText>
        </View>
        <View style={styles.statBox}>
          <ThemedText style={[styles.statValue, { color: Colors.light.primary }]}>
            {stats.totalPayments || 0}
          </ThemedText>
          <ThemedText style={styles.statLabel}>Payments</ThemedText>
        </View>
      </View>
    </Card>
  );
};

/**
 * PaymentsListScreen
 * Shows payment history with filtering and stats
 */
export default function PaymentsListScreen({
  payments = [],
  stats = null,
  onBack,
  onPaymentPress,
  onDeletePayment,
  onAddPayment,
  onRefresh,
  loading = false,
  refreshing = false,
  onLoadMore,
  hasMore = false,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterApp, setFilterApp] = useState(null);

  // Filter payments
  const filteredPayments = useMemo(() => {
    let result = payments;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(p =>
        (p.distributor?.name || '').toLowerCase().includes(q) ||
        (p.payeeName || '').toLowerCase().includes(q) ||
        (p.transactionId || '').toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q)
      );
    }

    if (filterApp) {
      result = result.filter(p => p.paymentApp === filterApp);
    }

    return result;
  }, [payments, searchQuery, filterApp]);

  // Get unique payment apps for filter
  const paymentApps = useMemo(() => {
    const apps = new Set(payments.map(p => p.paymentApp).filter(Boolean));
    return Array.from(apps);
  }, [payments]);

  const renderPayment = useCallback(({ item }) => (
    <PaymentRow
      item={item}
      onPress={onPaymentPress}
      onDelete={onDeletePayment}
    />
  ), [onPaymentPress, onDeletePayment]);

  const keyExtractor = useCallback((item) => item.id, []);

  const ListHeader = () => (
    <>
      {/* Stats */}
      <StatsCard stats={stats} />

      {/* Search */}
      <View style={styles.searchContainer}>
        <MaterialIcons name="search" size={20} color={Colors.light.iconMuted} style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search payments..."
          placeholderTextColor={Colors.light.placeholder}
        />
        {searchQuery.length > 0 && (
          <Pressable onPress={() => setSearchQuery('')}>
            <MaterialIcons name="cancel" size={20} color={Colors.light.iconMuted} />
          </Pressable>
        )}
      </View>

      {/* App Filters */}
      {paymentApps.length > 0 && (
        <View style={styles.filterRow}>
          <Pressable
            style={[styles.filterChip, !filterApp && styles.filterChipActive]}
            onPress={() => setFilterApp(null)}
          >
            <ThemedText style={[styles.filterChipText, !filterApp && styles.filterChipTextActive]}>
              All
            </ThemedText>
          </Pressable>
          {paymentApps.map(app => (
            <Pressable
              key={app}
              style={[styles.filterChip, filterApp === app && styles.filterChipActive]}
              onPress={() => setFilterApp(filterApp === app ? null : app)}
            >
              <ThemedText style={[styles.filterChipText, filterApp === app && styles.filterChipTextActive]}>
                {getPaymentAppName(app)}
              </ThemedText>
            </Pressable>
          ))}
        </View>
      )}

      {/* Results Count */}
      <View style={styles.resultsHeader}>
        <ThemedText style={styles.resultsCount}>
          {filteredPayments.length} payment{filteredPayments.length !== 1 ? 's' : ''}
        </ThemedText>
      </View>
    </>
  );

  const ListEmpty = () => (
    <View style={styles.emptyContainer}>
      <MaterialIcons name="payment" size={48} color={Colors.light.iconMuted} />
      <ThemedText style={styles.emptyTitle}>No Payments Yet</ThemedText>
      <ThemedText style={styles.emptySubtitle}>
        Google Pay, PhonePe ya kisi bhi UPI app se payment karke receipt is app me share karein.
      </ThemedText>
      <PrimaryButton
        title="Record Payment"
        icon="add-circle-outline"
        onPress={onAddPayment}
        fullWidth={false}
      />
    </View>
  );

  const ListFooter = () => <ListFooterLoader loading={hasMore && loading && payments.length > 0} />;

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar
          title="Payments"
          onBack={onBack}
          rightIcon="add-circle-outline"
          onRightPress={onAddPayment}
        />

        <FlatList
          data={filteredPayments}
          renderItem={renderPayment}
          keyExtractor={keyExtractor}
          ListHeaderComponent={ListHeader}
          ListEmptyComponent={payments.length === 0 ? (loading ? <SkeletonList rows={6} /> : ListEmpty) : null}
          ListFooterComponent={ListFooter}
          onEndReached={hasMore ? onLoadMore : undefined}
          onEndReachedThreshold={0.5}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[Colors.light.primary]}
              tintColor={Colors.light.primary}
            />
          }
        />

      </SafeAreaView>
    </ThemedView>
  );
}

const styles = themedStyles(() => ({
  container: {
    flex: 1,
    backgroundColor: Colors.light.surface,
  },
  safeArea: {
    flex: 1,
  },
  listContent: {
    padding: 16,
  },

  // Stats Card
  statsCard: {
    padding: 20,
    marginBottom: 12,
  },
  statsRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 16,
    alignItems: 'center',
  },
  statBox: { flexGrow: 1, alignItems: 'center' },
  statValue: {
    fontSize: FontSize.title,
    fontWeight: '700',
    color: Colors.light.success,
  },
  statLabel: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 4,
  },

  // Search
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.card,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: FontSize.body,
    color: Colors.light.text,
  },

  // Filter
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  filterChipActive: { backgroundColor: Colors.light.primaryLight, borderColor: Colors.light.primary },
  filterChipText: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  filterChipTextActive: { color: Colors.light.primary, fontWeight: '700' },

  // Results Header
  resultsHeader: {
    marginBottom: 8,
  },
  resultsCount: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    fontWeight: '600',
  },

  // Payment Row
  paymentRow: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  paymentRowPressed: {
    opacity: 0.7,
  },
  paymentRowLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 12,
  },
  paymentRowInfo: {
    flex: 1,
  },
  paymentPayee: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  paymentMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 4,
  },
  paymentDate: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
  },
  paymentTxnId: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    maxWidth: 140,
  },
  paymentRowRight: {
    alignItems: 'flex-end',
    gap: 6,
    marginLeft: 12,
  },
  paymentAmount: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.success,
  },
  appBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  appBadgeText: {
    fontSize: FontSize.small,
    fontWeight: '600',
  },

  // Empty State
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 32,
  },
  emptyTitle: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 16,
  },
  emptySubtitle: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 24,
  },

  // Loading
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
  },
}));
