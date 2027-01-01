import React, { useState, useCallback, useEffect } from 'react';
import { View, FlatList, Pressable, ActivityIndicator, Alert, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';

import ListFooterLoader from '@/components/ui/ListFooterLoader';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import SecondaryButton from '@/components/ui/SecondaryButton';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { formatDDMMYYYY, billDisplayDateShort } from '@/utils/dateFormat';
import PressableScale from '@/components/ui/PressableScale';
import { useRouter } from 'expo-router';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Info Row Component
 */
const InfoRow = ({ icon, label, value }) => {
  if (!value) return null;
  
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>
        <MaterialIcons name={icon} size={20} color={Colors.light.textMuted} />
      </View>
      <View style={styles.infoContent}>
        <ThemedText style={styles.infoLabel}>{label}</ThemedText>
        <ThemedText style={styles.infoValue}>{value}</ThemedText>
      </View>
    </View>
  );
};

/**
 * Bill Row Component
 */
const BillRow = React.memo(({ item, onPress, onDelete }) => {
  const formatDate = (dateString) => {
    if (!dateString) return 'No Date';
    return formatDDMMYYYY(dateString);
  };

  return (
    <PressableScale
      onPress={() => onPress?.(item)}
      style={({ pressed }) => [
        styles.billRow,
        pressed && styles.billRowPressed,
      ]}
    >
      <View style={styles.billRowLeft}>
        <ThemedText style={styles.billInvoice}>
          {item.invoiceNumber || 'No Invoice #'}
        </ThemedText>
        <ThemedText style={styles.billDate}>
          {billDisplayDateShort(item)}
        </ThemedText>
      </View>
      <View style={styles.billRowRight}>
        <ThemedText style={styles.billAmount}>
          ₹{parseFloat(item.grandTotal || 0).toFixed(2)}
        </ThemedText>
        <Chip
          label={item.paymentType || 'Cash'}
          variant={item.paymentType?.toLowerCase() === 'credit' ? 'credit' : 'default'}
          size="small"
        />
      </View>
      {onDelete && (
        <Pressable
          onPress={() => onDelete(item)}
          hitSlop={10}
          accessibilityLabel={`Delete invoice ${item.invoiceNumber || ''}`}
          style={({ pressed }) => [styles.billDeleteButton, pressed && { opacity: 0.6 }]}
        >
          <MaterialIcons name="delete-outline" size={16} color={Colors.light.danger} />
        </Pressable>
      )}
    </PressableScale>
  );
});

BillRow.displayName = 'BillRow';

/**
 * DistributorDetailScreen
 * Shows distributor details and their bills
 */
export default function DistributorDetailScreen({
  distributor,
  bills = [],
  onBack,
  onEdit,
  onDelete,
  onBillPress,
  onBillDelete,
  onLoadMoreBills,
  // Invoice-number search (run on the server by the parent)
  billsTotal = 0,
  billSearch = '',
  onBillSearchChange,
  searchingBills = false,
  loading = false,
  hasMoreBills = false,
  loadingMoreBills = false,
  // Payment props
  paymentStats = null,
  recentPayments = [],
  onViewPayments,
  // Returns waiting for credit; null until known
  pendingReturns = null,
}) {
  const router = useRouter();
  // Hooks must run on every render, so they sit above the early return below. They used
  // to sit after it: if `distributor` flipped between null and set while mounted (e.g.
  // clearSelectedDistributor() after a delete), React threw "Rendered fewer hooks than
  // expected" and the screen crashed.
  const renderBill = useCallback(({ item }) => (
    <BillRow item={item} onPress={onBillPress} onDelete={onBillDelete} />
  ), [onBillPress, onBillDelete]);

  const keyExtractor = useCallback((item) => item.id, []);

  if (!distributor) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <AppBar title="Distributor" onBack={onBack} />
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={Colors.light.primary} />
          </View>
        </SafeAreaView>
      </ThemedView>
    );
  }

  const formatAmount = (amount) => {
    if (!amount) return '₹0';
    return `₹${parseFloat(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  };

  const formatDate = (dateString) => {
    if (!dateString) return '-';
    return formatDDMMYYYY(dateString);
  };

  const handleDelete = () => {
    Alert.alert(
      'Delete Distributor',
      `"${distributor.name}" delete karein? Ye wapas nahi hoga.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Delete', 
          style: 'destructive',
          onPress: onDelete 
        },
      ]
    );
  };


  // A JSX element, not a component: a component defined here would be a new type each
  // render, remounting the search box and closing the keyboard on every keystroke.
  const listHeader = (
    <>
      {/* Profile Card */}
      <Card style={styles.profileCard}>
        <View style={styles.profileHeader}>
          <View style={styles.avatarLarge}>
            <ThemedText style={styles.avatarTextLarge}>
              {(distributor.name || 'D').charAt(0).toUpperCase()}
            </ThemedText>
          </View>
          <View style={styles.profileInfo}>
            <ThemedText style={styles.profileName}>{distributor.name}</ThemedText>
            {distributor.gstin && (
              <View style={styles.gstinBadge}>
                <ThemedText style={styles.gstinBadgeText}>
                  GST: {distributor.gstin}
                </ThemedText>
              </View>
            )}
          </View>
        </View>

        {/* Stats */}
        <View style={styles.statsContainer}>
          <View style={styles.statBox}>
            <ThemedText style={styles.statBoxValue}>
              {distributor.totalBills || 0}
            </ThemedText>
            <ThemedText style={styles.statBoxLabel}>Total Bills</ThemedText>
          </View>
          <View style={styles.statBox}>
            <ThemedText style={styles.statBoxValue}>
              {distributor.totalProducts || 0}
            </ThemedText>
            <ThemedText style={styles.statBoxLabel}>Products</ThemedText>
          </View>
          <View style={styles.statBox}>
            <ThemedText style={[styles.statBoxValue, styles.statBoxValueGreen]}>
              {formatAmount(distributor.totalAmount)}
            </ThemedText>
            <ThemedText style={styles.statBoxLabel}>Total Purchase</ThemedText>
          </View>
        </View>
      </Card>

      {/* Contact Details Card */}
      <Card style={styles.detailsCard}>
        <ThemedText style={styles.sectionTitle}>Contact Details</ThemedText>
        
        <InfoRow 
          icon="call" 
          label="Phone" 
          value={distributor.phone} 
        />
        <InfoRow 
          icon="mail-outline" 
          label="Email" 
          value={distributor.email} 
        />
        <InfoRow 
          icon="location-on" 
          label="Address" 
          value={distributor.address} 
        />
        <InfoRow 
          icon="description" 
          label="Drug License" 
          value={distributor.dlNumber} 
        />
        <InfoRow 
          icon="event" 
          label="Last Transaction" 
          value={formatDate(distributor.lastTransaction)} 
        />
        
        {distributor.notes && (
          <View style={styles.notesSection}>
            <ThemedText style={styles.notesLabel}>Notes</ThemedText>
            <ThemedText style={styles.notesText}>{distributor.notes}</ThemedText>
          </View>
        )}
      </Card>

      {/* Action Buttons */}
      <View style={styles.actionButtons}>
        <SecondaryButton
          title="Edit"
          icon="edit"
          onPress={onEdit}
          style={styles.actionButton}
        />
        <SecondaryButton
          title="Delete"
          icon="delete-outline"
          borderColor={Colors.light.danger}
          textColor={Colors.light.danger}
          onPress={handleDelete}
          style={styles.actionButton}
        />
      </View>

      {/* Purchase Return: send goods back to this distributor, or see what was sent */}
      <View style={styles.returnButtons}>
        <SecondaryButton
          title="Return Goods"
          icon="assignment-return"
          onPress={() =>
            router.push({ pathname: '/purchase-returns', params: { view: 'new', distributorId: distributor.id } })
          }
        />
        <SecondaryButton
          title={pendingReturns === null ? 'Returns dekho' : `Returns dekho · ${pendingReturns} pending`}
          icon="format-list-bulleted"
          onPress={() => router.push({ pathname: '/purchase-returns', params: { distributorId: distributor.id } })}
        />
      </View>

      {/* Payment Summary Card */}
      <Card style={styles.paymentSummaryCard}>
        <View style={styles.paymentSummaryHeader}>
          <View style={styles.paymentSummaryTitleRow}>
            <MaterialIcons name="payment" size={20} color={Colors.light.primary} />
            <ThemedText style={styles.sectionTitle}>Payment History</ThemedText>
          </View>
          {onViewPayments && (
            <Pressable onPress={onViewPayments}>
              <ThemedText style={styles.viewAllLink}>View All</ThemedText>
            </Pressable>
          )}
        </View>

        {paymentStats ? (
          <View style={styles.paymentStatsRow}>
            <View style={styles.paymentStatBox}>
              <ThemedText style={styles.paymentStatValue}>
                {formatAmount(paymentStats.totalPaid)}
              </ThemedText>
              <ThemedText style={styles.paymentStatLabel}>Total Paid</ThemedText>
            </View>
            <View style={styles.paymentStatBox}>
              <ThemedText style={[styles.paymentStatValue, { color: Colors.light.primary }]}>
                {paymentStats.totalPayments || 0}
              </ThemedText>
              <ThemedText style={styles.paymentStatLabel}>Payments</ThemedText>
            </View>
          </View>
        ) : (
          <View style={styles.noPayments}>
            <MaterialIcons name="payment" size={40} color={Colors.light.iconMuted} />
            <ThemedText style={styles.noPaymentsText}>Koi payment nahi hai</ThemedText>
            <ThemedText style={styles.noPaymentsHint}>
              UPI app se receipt share karein, yahan dikhegi
            </ThemedText>
          </View>
        )}

        {recentPayments.length > 0 && (
          <View style={styles.recentPaymentsList}>
            {recentPayments.slice(0, 3).map((payment) => (
              <View key={payment.id} style={styles.recentPaymentRow}>
                <View style={[
                  styles.paymentStatusDot,
                  { backgroundColor: payment.paymentStatus === 'success' ? Colors.light.success : Colors.light.warning },
                ]} />
                <View style={styles.recentPaymentInfo}>
                  <ThemedText style={styles.recentPaymentAmount}>
                    ₹{parseFloat(payment.amount).toLocaleString('en-IN')}
                  </ThemedText>
                  <ThemedText style={styles.recentPaymentDate}>
                    {payment.paymentDate
                      ? formatDDMMYYYY(payment.paymentDate)
                      : '-'}
                  </ThemedText>
                </View>
                {payment.paymentApp && (
                  <ThemedText style={styles.recentPaymentApp}>
                    {payment.paymentApp.replace('_', ' ')}
                  </ThemedText>
                )}
              </View>
            ))}
          </View>
        )}
      </Card>

      {/* Bills Section Header */}
      <View style={styles.billsHeader}>
        <ThemedText style={styles.sectionTitle}>Bills History</ThemedText>
        <ThemedText style={styles.billsCount}>
          {billSearch.trim()
            ? `${billsTotal} match${billsTotal === 1 ? '' : 'es'}`
            : `${billsTotal || bills.length} bills`}
        </ThemedText>
      </View>

      {onBillSearchChange && (
        <View style={styles.billSearchBar}>
          <MaterialIcons name="search" size={20} color={Colors.light.iconMuted} />
          <TextInput
            style={styles.billSearchInput}
            value={billSearch}
            onChangeText={onBillSearchChange}
            placeholder="Search by invoice number"
            placeholderTextColor={Colors.light.placeholder}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="search"
          />
          {searchingBills ? (
            <ActivityIndicator size="small" color={Colors.light.primary} />
          ) : billSearch.length > 0 ? (
            <Pressable onPress={() => onBillSearchChange('')} hitSlop={8} accessibilityLabel="Clear invoice search">
              <MaterialIcons name="cancel" size={20} color={Colors.light.textMuted} />
            </Pressable>
          ) : null}
        </View>
      )}
    </>
  );

  const ListEmpty = () => (
    <View style={styles.emptyBills}>
      <MaterialIcons name={billSearch.trim() ? 'search' : 'receipt-long'} size={48} color={Colors.light.textMuted} />
      <ThemedText style={styles.emptyText}>
        {billSearch.trim()
          ? searchingBills ? 'Searching…' : `"${billSearch.trim()}" invoice nahi mila`
          : 'Koi bill nahi mila'}
      </ThemedText>
    </View>
  );

  const ListFooter = () => <ListFooterLoader loading={hasMoreBills && (loadingMoreBills || loading)} />;

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar 
          title="Distributor Details" 
          onBack={onBack}
        />

        <FlatList
          data={bills}
          renderItem={renderBill}
          keyExtractor={keyExtractor}
          ListHeaderComponent={listHeader}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={ListEmpty}
          ListFooterComponent={ListFooter}
          onEndReached={hasMoreBills ? onLoadMoreBills : undefined}
          onEndReachedThreshold={0.5}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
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
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    padding: 16,
  },
  profileCard: {
    padding: 20,
    marginBottom: 12,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  avatarLarge: {
    width: 64,
    height: 64,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Colors.light.primaryBorder,
  },
  avatarTextLarge: {
    fontSize: FontSize.title,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  profileInfo: {
    marginLeft: 16,
    flex: 1,
  },
  profileName: {
    fontSize: FontSize.title,
    fontWeight: '700',
    color: Colors.light.text,
  },
  gstinBadge: {
    backgroundColor: Colors.light.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    marginTop: 6,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  gstinBadgeText: {
    fontSize: FontSize.small,
    color: Colors.light.primary,
    fontWeight: '600',
  },
  statsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  statBox: { flexGrow: 1, alignItems: 'center' },
  statBoxValue: {
    fontSize: FontSize.title,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  statBoxValueGreen: {
    color: Colors.light.success,
  },
  statBoxLabel: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 4,
  },
  detailsCard: {
    padding: 16,
    marginBottom: 12,
    borderRadius: Radius.md,
  },
  sectionTitle: {
    flexShrink: 1,
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.textMuted,
    marginBottom: 16,
    textTransform: 'uppercase',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  infoIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.lightGray,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  infoContent: {
    flex: 1,
    marginLeft: 12,
  },
  infoLabel: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    textTransform: 'uppercase',
  },
  infoValue: {
    fontSize: FontSize.body,
    color: Colors.light.text,
    fontWeight: '600',
    marginTop: 2,
  },
  notesSection: {
    marginTop: 8,
    padding: 14,
    backgroundColor: Colors.light.warningLight,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.warningBorder,
  },
  notesLabel: {
    fontSize: FontSize.small,
    color: Colors.light.warning,
    fontWeight: '600',
  },
  notesText: {
    fontSize: FontSize.body,
    color: Colors.light.warning,
    marginTop: 4,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 24,
  },
  returnButtons: {
    gap: 12,
    marginBottom: 24,
  },
  actionButton: {
    flex: 1,
  },
  // Payment Summary
  paymentSummaryCard: {
    padding: 16,
    marginBottom: 12,
  },
  paymentSummaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  paymentSummaryTitleRow: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  viewAllLink: {
    fontSize: FontSize.body,
    color: Colors.light.primary,
    fontWeight: '600',
  },
  paymentStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.sm,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  paymentStatBox: { flexGrow: 1, alignItems: 'center' },
  paymentStatValue: {
    fontSize: FontSize.title,
    fontWeight: '700',
    color: Colors.light.success,
  },
  paymentStatLabel: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  noPayments: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  noPaymentsText: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    marginTop: 8,
    fontWeight: '600',
  },
  noPaymentsHint: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 4,
    textAlign: 'center',
  },
  recentPaymentsList: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingTop: 12,
  },
  recentPaymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  paymentStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 10,
  },
  recentPaymentInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  recentPaymentAmount: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  recentPaymentDate: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
  },
  recentPaymentApp: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    textTransform: 'capitalize',
  },
  billsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  billsCount: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
  },
  billSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.light.card,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  billSearchInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: FontSize.body,
    color: Colors.light.text,
  },
  billRow: {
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
  billDeleteButton: {
    paddingLeft: 12,
    paddingVertical: 4,
    justifyContent: 'center',
  },
  billRowPressed: {
    opacity: 0.7,
  },
  billRowLeft: {
    flex: 1,
  },
  billInvoice: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  billDate: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  billRowRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  billAmount: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.success,
  },
  emptyBills: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  emptyText: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    marginTop: 12,
  },
}));
