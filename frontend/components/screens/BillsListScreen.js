import React, { useState, useCallback } from 'react';
import { View, StyleSheet, TextInput, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import { formatDDMMYYYY, billDisplayDateShort } from '@/utils/dateFormat';
import { FlashList } from '@shopify/flash-list';
import PressableScale from '@/components/ui/PressableScale';
import { SkeletonList } from '@/components/ui/Skeleton';
import { Colors, FontSize, Radius } from '@/constants/theme';

/**
 * Bill List Item Component (Memoized for performance)
 */
const BillListItem = React.memo(({ item, onPress }) => {
  const getPaymentVariant = (type) => {
    if (type?.toLowerCase() === 'credit') return 'credit';
    if (type?.toLowerCase() === 'cash') return 'cash';
    return 'default';
  };

  // Get distributor name (prefer distributor relation, fallback to pharmacyName)
  const getDistributorName = () => {
    if (item.distributor?.name) return item.distributor.name;
    if (item.pharmacyName) return item.pharmacyName;
    return 'Unknown Distributor';
  };

  // Check if this is a legacy record (no distributor linked)
  const isLegacyRecord = !item.distributorId && item.pharmacyName;

  return (
    <PressableScale onPress={() => onPress(item)} style={styles.billCard}>
      <Card style={styles.billCardInner}>
        {/* Top Row: Distributor Name + Amount */}
        <View style={styles.billCardHeader}>
          <View style={styles.distributorNameContainer}>
            <ThemedText style={styles.pharmacyName}>
              {getDistributorName()}
            </ThemedText>
            {isLegacyRecord && (
              <View style={styles.legacyBadge}>
                <ThemedText style={styles.legacyBadgeText}>Legacy</ThemedText>
              </View>
            )}
          </View>
          <ThemedText style={styles.amount}>
            ₹{item.grandTotal || item.totalAmount || '0'}
          </ThemedText>
        </View>

        {/* The invoice number is what people search this list by — show the match. */}
        {item.invoiceNumber ? (
          <ThemedText style={styles.invoiceNumber}>
            #{item.invoiceNumber}
          </ThemedText>
        ) : null}

        {/* Bottom Row: Date + Payment Type Chips */}
        <View style={styles.billCardFooter}>
          {/* Was the raw ISO value ("2026-03-09T00:00:00.000Z"). Now DD-MM-YYYY, and an
              upload date standing in for a missing invoice date is marked as such. */}
          <Chip label={billDisplayDateShort(item)} variant="default" />
          <View style={styles.chipSpacer} />
          <Chip
            label={item.paymentType || 'Cash'}
            variant={getPaymentVariant(item.paymentType)}
          />
        </View>
      </Card>
    </PressableScale>
  );
});

BillListItem.displayName = 'BillListItem';

/**
 * Loading Skeleton Component
 */
const LoadingSkeleton = () => <SkeletonList rows={7} style={{ paddingHorizontal: 0 }} />;

/**
 * BillsListScreen
 * Shows all bills with search and filter
 * IMPORTANT: Keep existing navigation logic
 */
export default function BillsListScreen({
  bills = [],
  onBillPress,
  onFilterPress,
  onBack,
  loading = false,
  refreshing = false,
  onRefresh,
}) {
  const [searchQuery, setSearchQuery] = useState('');

  // Filter bills based on search query.
  //
  // Invoice numbers match ignoring case AND separators, so "A-004189" finds "A004189" —
  // the same rule the backend's search uses. Dates are matched against what is actually
  // on screen (DD-MM-YYYY); the raw value is an ISO timestamp, so searching "09-03"
  // used to match nothing.
  const filteredBills = useCallback(() => {
    if (!searchQuery.trim()) return bills;

    const query = searchQuery.trim().toLowerCase();
    const normalizeInvoice = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const qInvoice = normalizeInvoice(searchQuery);

    return bills.filter((bill) => {
      if (qInvoice && normalizeInvoice(bill.invoiceNumber).includes(qInvoice)) return true;
      if (bill.pharmacyName?.toLowerCase().includes(query)) return true;
      if (bill.distributor?.name?.toLowerCase().includes(query)) return true;
      return formatDDMMYYYY(bill.invoiceDate).includes(query);
    });
  }, [bills, searchQuery]);

  const renderItem = useCallback(
    ({ item }) => <BillListItem item={item} onPress={onBillPress} />,
    [onBillPress]
  );

  const keyExtractor = useCallback((item) => item.id || item.invoiceNumber, []);

  const ListEmptyComponent = useCallback(
    () => (
      <View style={styles.emptyContainer}>
        <MaterialIcons name="receipt-long" size={48} color={Colors.light.textMuted} />
        <ThemedText style={styles.emptyTitle}>Koi bill nahi mila</ThemedText>
        <ThemedText style={styles.emptySubtitle}>
          {searchQuery
            ? 'Search badal kar dekhein'
            : 'Pehla bill scan karein'}
        </ThemedText>
      </View>
    ),
    [searchQuery]
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar
          title="All Bills"
          onBack={onBack}
          // Only offer the filter affordance when a caller actually handles it —
          // otherwise it renders as a button that silently does nothing.
          {...(onFilterPress ? { rightIcon: 'options-outline', onRightPress: onFilterPress } : {})}
        />

        <View style={styles.content}>
          {/* Search Bar */}
          <View style={styles.searchBar}>
            <MaterialIcons name="search" size={20} color={Colors.light.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search invoice #, distributor, date..."
              placeholderTextColor={Colors.light.placeholder}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <Pressable onPress={() => setSearchQuery('')}>
                <MaterialIcons name="cancel" size={20} color={Colors.light.textMuted} />
              </Pressable>
            )}
          </View>

          {/* Bills List */}
          {loading ? (
            <LoadingSkeleton />
          ) : (
            // FlashList recycles row views instead of creating one per bill, so a
            // long list scrolls without dropping frames — the same list component
            // Shopify built for exactly this kind of feed.
            <FlashList
              data={filteredBills()}
              renderItem={renderItem}
              keyExtractor={keyExtractor}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              ListEmptyComponent={ListEmptyComponent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              refreshing={refreshing}
              onRefresh={onRefresh}
            />
          )}
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  invoiceNumber: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
    marginTop: 2,
    marginBottom: 6,
  },
  container: {
    flex: 1,
    backgroundColor: Colors.light.surface,
  },
  safeArea: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.card,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    minHeight: 50,
    paddingHorizontal: 14,
    marginTop: 16,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    fontSize: FontSize.body,
    fontWeight: '500',
    color: Colors.light.text,
    marginLeft: 10,
  },
  listContent: {
    paddingBottom: 16,
  },
  billCard: {
    marginBottom: 12,
  },
  billCardPressed: {
    opacity: 0.8,
  },
  billCardInner: {
    borderWidth: 1,
    borderColor: Colors.light.lightGray,
  },
  billCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  distributorNameContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  pharmacyName: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
    flexShrink: 1,
  },
  legacyBadge: {
    backgroundColor: Colors.light.warningLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    marginLeft: 8,
    borderWidth: 1,
    borderColor: Colors.light.warningBorder,
  },
  legacyBadgeText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.warning,
  },
  amount: {
    fontSize: FontSize.heading,
    fontWeight: '800',
    color: Colors.light.text,
  },
  billCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  chipSpacer: {
    width: 8,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
  },
  emptyTitle: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 16,
  },
  emptySubtitle: {
    fontSize: FontSize.body,
    fontWeight: '500',
    color: Colors.light.textMuted,
    marginTop: 8,
  },
  skeletonContainer: {
    padding: 16,
  },
  skeletonCard: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 16,
    marginBottom: 12,
    height: 80,
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: Colors.light.lightGray,
  },
  skeletonLine: {
    height: 20,
    backgroundColor: Colors.light.lightGray,
    borderRadius: Radius.sm,
    width: '70%',
  },
  skeletonLineSm: {
    height: 16,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.sm,
    width: '40%',
  },
});
