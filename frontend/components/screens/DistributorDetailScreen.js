import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  FlatList,
  Pressable,
  ActivityIndicator,
  Alert,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { Ionicons } from '@expo/vector-icons';
import ListFooterLoader from '@/components/ui/ListFooterLoader';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import SecondaryButton from '@/components/ui/SecondaryButton';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { formatDDMMYYYY, billDisplayDateShort } from '@/utils/dateFormat';
import PressableScale from '@/components/ui/PressableScale';
import { useRouter } from 'expo-router';
import { Colors } from '@/constants/theme';

/**
 * Info Row Component
 */
const InfoRow = ({ icon, label, value }) => {
  if (!value) return null;
  
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={18} color="#64748B" />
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
          <Ionicons name="trash-outline" size={17} color="#DC2626" />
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
      `Are you sure you want to delete "${distributor.name}"? This action cannot be undone.`,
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
          <View style={styles.statBoxDivider} />
          <View style={styles.statBox}>
            <ThemedText style={styles.statBoxValue}>
              {distributor.totalProducts || 0}
            </ThemedText>
            <ThemedText style={styles.statBoxLabel}>Products</ThemedText>
          </View>
          <View style={styles.statBoxDivider} />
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
          icon="call-outline" 
          label="Phone" 
          value={distributor.phone} 
        />
        <InfoRow 
          icon="mail-outline" 
          label="Email" 
          value={distributor.email} 
        />
        <InfoRow 
          icon="location-outline" 
          label="Address" 
          value={distributor.address} 
        />
        <InfoRow 
          icon="document-text-outline" 
          label="Drug License" 
          value={distributor.dlNumber} 
        />
        <InfoRow 
          icon="calendar-outline" 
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
          icon="create-outline"
          onPress={onEdit}
          style={styles.actionButton}
        />
        <SecondaryButton
          title="Delete"
          icon="trash-outline"
          borderColor="#DC2626"
          textColor="#DC2626"
          onPress={handleDelete}
          style={styles.actionButton}
        />
      </View>

      {/* Purchase Return: send goods back to this distributor */}
      <View style={styles.actionButtons}>
        <SecondaryButton
          title="Return goods"
          icon="arrow-undo-outline"
          borderColor="#BFDBFE"
          textColor="#1D4ED8"
          onPress={() =>
            router.push({ pathname: '/purchase-returns', params: { view: 'new', distributorId: distributor.id } })
          }
          style={styles.actionButton}
        />
        <SecondaryButton
          title="Returns"
          icon="list-outline"
          onPress={() => router.push({ pathname: '/purchase-returns', params: { distributorId: distributor.id } })}
          style={styles.actionButton}
        />
      </View>

      {/* Payment Summary Card */}
      <Card style={styles.paymentSummaryCard}>
        <View style={styles.paymentSummaryHeader}>
          <View style={styles.paymentSummaryTitleRow}>
            <MaterialIcons name="payment" size={18} color={Colors.light.primary} />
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
            <View style={styles.paymentStatDivider} />
            <View style={styles.paymentStatBox}>
              <ThemedText style={[styles.paymentStatValue, { color: Colors.light.primary }]}>
                {paymentStats.totalPayments || 0}
              </ThemedText>
              <ThemedText style={styles.paymentStatLabel}>Payments</ThemedText>
            </View>
          </View>
        ) : (
          <View style={styles.noPayments}>
            <MaterialIcons name="payment" size={32} color="#CBD5E1" />
            <ThemedText style={styles.noPaymentsText}>No payments recorded</ThemedText>
            <ThemedText style={styles.noPaymentsHint}>
              Share payment receipts from UPI apps to track them here
            </ThemedText>
          </View>
        )}

        {recentPayments.length > 0 && (
          <View style={styles.recentPaymentsList}>
            {recentPayments.slice(0, 3).map((payment) => (
              <View key={payment.id} style={styles.recentPaymentRow}>
                <View style={[
                  styles.paymentStatusDot,
                  { backgroundColor: payment.paymentStatus === 'success' ? '#059669' : '#D97706' },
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
          <Ionicons name="search" size={18} color={Colors.light.iconMuted} />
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
              <Ionicons name="close-circle" size={18} color="#CBD5E1" />
            </Pressable>
          ) : null}
        </View>
      )}
    </>
  );

  const ListEmpty = () => (
    <View style={styles.emptyBills}>
      <Ionicons name={billSearch.trim() ? 'search-outline' : 'receipt-outline'} size={48} color="#CBD5E1" />
      <ThemedText style={styles.emptyText}>
        {billSearch.trim()
          ? searchingBills ? 'Searching…' : `No invoice matching "${billSearch.trim()}"`
          : 'No bills found'}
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

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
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
    marginBottom: 16,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  avatarLarge: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Colors.light.primaryBorder,
  },
  avatarTextLarge: {
    fontSize: 28,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  profileInfo: {
    marginLeft: 16,
    flex: 1,
  },
  profileName: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0F172A',
  },
  gstinBadge: {
    backgroundColor: Colors.light.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    marginTop: 6,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  gstinBadgeText: {
    fontSize: 12,
    color: Colors.light.primary,
    fontWeight: '600',
  },
  statsContainer: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statBoxDivider: {
    width: 1,
    backgroundColor: '#E2E8F0',
    marginHorizontal: 16,
  },
  statBoxValue: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  statBoxValueGreen: {
    color: '#059669',
  },
  statBoxLabel: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  detailsCard: {
    padding: 16,
    marginBottom: 16,
    borderRadius: 18,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 16,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  infoIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  infoContent: {
    flex: 1,
    marginLeft: 12,
  },
  infoLabel: {
    fontSize: 11,
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  infoValue: {
    fontSize: 14,
    color: '#0F172A',
    fontWeight: '600',
    marginTop: 2,
  },
  notesSection: {
    marginTop: 8,
    padding: 14,
    backgroundColor: '#FEF3C7',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  notesLabel: {
    fontSize: 12,
    color: '#92400E',
    fontWeight: '600',
  },
  notesText: {
    fontSize: 14,
    color: '#92400E',
    marginTop: 4,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 24,
  },
  actionButton: {
    flex: 1,
  },
  // Payment Summary
  paymentSummaryCard: {
    padding: 16,
    marginBottom: 16,
  },
  paymentSummaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  paymentSummaryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  viewAllLink: {
    fontSize: 13,
    color: Colors.light.primary,
    fontWeight: '600',
  },
  paymentStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  paymentStatBox: {
    flex: 1,
    alignItems: 'center',
  },
  paymentStatDivider: {
    width: 1,
    height: 32,
    backgroundColor: '#E2E8F0',
    marginHorizontal: 12,
  },
  paymentStatValue: {
    fontSize: 18,
    fontWeight: '700',
    color: '#059669',
  },
  paymentStatLabel: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  noPayments: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  noPaymentsText: {
    fontSize: 14,
    color: '#64748B',
    marginTop: 8,
    fontWeight: '600',
  },
  noPaymentsHint: {
    fontSize: 12,
    color: Colors.light.textMuted,
    marginTop: 4,
    textAlign: 'center',
  },
  recentPaymentsList: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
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
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  recentPaymentDate: {
    fontSize: 12,
    color: '#64748B',
  },
  recentPaymentApp: {
    fontSize: 10,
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
    fontSize: 14,
    color: '#64748B',
  },
  billSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  billSearchInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 15,
    color: '#0F172A',
  },
  billRow: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
    borderWidth: 1,
    borderColor: 'rgba(226,232,240,0.6)',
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
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  billDate: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  billRowRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  billAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: '#059669',
  },
  emptyBills: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  emptyText: {
    fontSize: 14,
    color: '#64748B',
    marginTop: 12,
  },
});
