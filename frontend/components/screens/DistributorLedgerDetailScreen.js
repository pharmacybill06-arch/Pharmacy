import React, { useState, useMemo } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Image, ActivityIndicator, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import PrimaryButton from '@/components/ui/PrimaryButton';
import SecondaryButton from '@/components/ui/SecondaryButton';
import { getFileUrl } from '@/services/api';
import { formatDDMMYYYYOr, billDisplayDateShort } from '@/utils/dateFormat';
import { SkeletonList } from '@/components/ui/Skeleton';
import PressableScale from '@/components/ui/PressableScale';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

function formatAmount(amount) {
  const n = parseFloat(amount) || 0;
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function formatDate(dateString) {
  return formatDDMMYYYYOr(dateString, '-');
}

const STATUS_VARIANT = { unpaid: 'default', partial: 'warning', paid: 'success', overdue: 'danger' };
const STATUS_LABEL = { unpaid: 'Unpaid', partial: 'Partial', paid: 'Paid', overdue: 'Overdue' };

const MODE_ICON = {
  upi: 'smartphone',
  cash: 'payments',
  cheque: 'description',
  neft_rtgs: 'swap-horiz',
  credit_note: 'receipt-long',
};
const MODE_LABEL = {
  upi: 'UPI',
  cash: 'Cash',
  cheque: 'Cheque',
  neft_rtgs: 'NEFT/RTGS',
  credit_note: 'Credit Note',
};

function TabBar({ active, onChange }) {
  const tabs = [
    { key: 'bills', label: 'Bills' },
    { key: 'payments', label: 'Payments' },
    { key: 'ledger', label: 'Ledger' },
  ];
  return (
    <View style={styles.tabBar}>
      {tabs.map((tab) => (
        <Pressable
          key={tab.key}
          style={[styles.tabButton, active === tab.key && styles.tabButtonActive]}
          onPress={() => onChange(tab.key)}
        >
          <ThemedText style={[styles.tabButtonText, active === tab.key && styles.tabButtonTextActive]}>
            {tab.label}
          </ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

const BillRow = React.memo(({ bill, onPress }) => (
  <PressableScale onPress={() => onPress?.(bill)} style={({ pressed }) => [styles.billCard, pressed && styles.rowPressed]}>
    <View style={styles.billCardTop}>
      <ThemedText style={styles.billInvoice}>
        {bill.invoiceNumber || `Invoice (${bill.id.slice(-6)})`}
      </ThemedText>
      {bill.isNonGst && <View style={{ marginRight: 6 }}><Chip label="No GST" variant="warning" /></View>}
      <Chip label={STATUS_LABEL[bill.status] || bill.status} variant={STATUS_VARIANT[bill.status] || 'default'} />
    </View>
    {bill.needsDetails && (
      <ThemedText style={styles.needsDetailsTag}>Details baaki, payment apne aap nahi lagega</ThemedText>
    )}
    <View style={styles.billCardDates}>
      <ThemedText style={styles.billDateText}>Billed {billDisplayDateShort(bill)}</ThemedText>
      {bill.dueDate && <ThemedText style={styles.billDateText}>· Due {formatDate(bill.dueDate)}</ThemedText>}
    </View>
    <View style={styles.billCardAmounts}>
      <View style={styles.billAmountBox}>
        <ThemedText style={styles.billAmountLabel}>Billed</ThemedText>
        <ThemedText style={styles.billAmountValue}>{formatAmount(bill.grandTotal)}</ThemedText>
      </View>
      <View style={styles.billAmountBox}>
        <ThemedText style={styles.billAmountLabel}>Paid</ThemedText>
        <ThemedText style={[styles.billAmountValue, { color: Colors.light.success }]}>{formatAmount(bill.paidAmount)}</ThemedText>
      </View>
      <View style={styles.billAmountBox}>
        <ThemedText style={styles.billAmountLabel}>Balance</ThemedText>
        <ThemedText style={[styles.billAmountValue, bill.balance > 0 && { color: Colors.light.danger }]}>
          {formatAmount(bill.balance)}
        </ThemedText>
      </View>
    </View>
  </PressableScale>
));
BillRow.displayName = 'BillRow';

const PaymentRow = React.memo(({ payment, onPress }) => (
  <PressableScale onPress={() => onPress?.(payment)} style={({ pressed }) => [styles.paymentCard, pressed && styles.rowPressed]}>
    <View style={styles.paymentIconWrap}>
      <MaterialIcons name={MODE_ICON[payment.paymentMethod] || 'payments'} size={20} color={Colors.light.primary} />
    </View>
    <View style={styles.paymentMain}>
      <View style={styles.paymentTopLine}>
        <ThemedText style={styles.paymentAmount}>{formatAmount(payment.amount)}</ThemedText>
        <ThemedText style={styles.paymentMode}>{MODE_LABEL[payment.paymentMethod] || payment.paymentMethod}</ThemedText>
      </View>
      {payment.isPostDated && <ThemedText style={styles.postDatedTag}>Post-dated cheque</ThemedText>}
      <ThemedText style={styles.paymentMeta}>
        {formatDate(payment.paymentDate)}
        {payment.referenceNumber ? ` · Ref ${payment.referenceNumber}` : ''}
      </ThemedText>
      {payment.allocations?.length > 0 && (
        <ThemedText style={styles.paymentAllocations}>
          {payment.allocations.map((a) =>
            a.allocationType === 'opening_balance' ? 'Opening balance' :
            a.allocationType === 'on_account' ? 'On account' :
            a.bill?.invoiceNumber || 'Invoice'
          ).join(', ')}
        </ThemedText>
      )}
    </View>
    {payment.screenshotPath ? (
      <Image source={{ uri: getFileUrl(payment.screenshotPath) }} style={styles.paymentThumb} />
    ) : (
      <View style={styles.paymentThumbPlaceholder}>
        <MaterialIcons name="image" size={16} color={Colors.light.textMuted} />
      </View>
    )}
  </PressableScale>
));
PaymentRow.displayName = 'PaymentRow';

// A Bina GST bill row opens its edit form, same as tapping it in the Bills tab.
const LedgerStatementRow = React.memo(({ row, onPress }) => (
  <Pressable
    disabled={!onPress}
    onPress={onPress}
    style={({ pressed }) => [styles.ledgerRow, pressed && onPress && styles.rowPressed]}
  >
    <View style={styles.ledgerRowLeft}>
      <ThemedText style={styles.ledgerDate}>{formatDate(row.date)}</ThemedText>
      <ThemedText style={styles.ledgerParticulars} numberOfLines={2}>{row.particulars}</ThemedText>
      {row.isNonGst && <ThemedText style={styles.nonGstTag}>No GST</ThemedText>}
    </View>
    <View style={styles.ledgerRowRight}>
      <ThemedText style={[styles.ledgerAmount, row.debit > 0 && styles.ledgerDebit]}>
        {row.debit > 0 ? formatAmount(row.debit) : '—'}
      </ThemedText>
      <ThemedText style={[styles.ledgerAmount, row.credit > 0 && styles.ledgerCredit]}>
        {row.credit > 0 ? formatAmount(row.credit) : '—'}
      </ThemedText>
      <ThemedText style={styles.ledgerRunning}>{formatAmount(row.runningBalance)}</ThemedText>
    </View>
  </Pressable>
));
LedgerStatementRow.displayName = 'LedgerStatementRow';

/**
 * Screen B — Distributor Ledger Detail
 */
export default function DistributorLedgerDetailScreen({
  distributor,
  bills = [],
  payments = [],
  ledgerRows = [],
  onBack,
  onRecordPayment,
  onAddNonGstBill,
  onAdjustAdvance,
  onBillPress,
  onPaymentPress,
  onEditOpeningBalance,
  loading = false,
}) {
  const [activeTab, setActiveTab] = useState('bills');

  const overdueBills = useMemo(() => bills.filter((b) => b.status === 'overdue'), [bills]);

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

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar title={distributor.name} onBack={onBack} />

        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Header card */}
          <Card style={styles.headerCard}>
            <View style={styles.headerTop}>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.headerName}>{distributor.name}</ThemedText>
                {distributor.phone && (
                  <Pressable onPress={() => Linking.openURL(`tel:${distributor.phone}`)} style={styles.phoneRow}>
                    <MaterialIcons name="call" size={16} color={Colors.light.primary} />
                    <ThemedText style={styles.phoneText}>{distributor.phone}</ThemedText>
                  </Pressable>
                )}
              </View>
            </View>

            <View style={styles.outstandingBlock}>
              <ThemedText style={styles.outstandingLabel}>Outstanding Balance</ThemedText>
              <ThemedText style={[styles.outstandingValue, distributor.outstanding <= 0 && { color: Colors.light.success }]}>
                {formatAmount(distributor.outstanding)}
              </ThemedText>
              {distributor.overdue > 0 && (
                <View style={styles.overduePill}>
                  <MaterialIcons name="error" size={16} color={Colors.light.danger} />
                  <ThemedText style={styles.overduePillText}>{formatAmount(distributor.overdue)} overdue ({overdueBills.length} bill{overdueBills.length !== 1 ? 's' : ''})</ThemedText>
                </View>
              )}
            </View>

            {distributor.openingBalance > 0 && (
              <Pressable onPress={onEditOpeningBalance} style={styles.openingBalanceRow}>
                <ThemedText style={styles.openingBalanceLabel}>Opening balance</ThemedText>
                <View style={styles.openingBalanceValueRow}>
                  <ThemedText style={styles.openingBalanceValue}>{formatAmount(distributor.openingBalance)}</ThemedText>
                  {distributor.openingBalanceRemaining < distributor.openingBalance && (
                    <ThemedText style={styles.openingBalanceSettled}>
                      ({formatAmount(distributor.openingBalanceRemaining)} remaining)
                    </ThemedText>
                  )}
                  <MaterialIcons name="edit" size={16} color={Colors.light.iconMuted} style={{ marginLeft: 6 }} />
                </View>
              </Pressable>
            )}

            {/* Advance money sitting on account: ask before adjusting (never automatic) */}
            {distributor.onAccountAvailable > 0.005 && onAdjustAdvance && bills.some((b) => b.balance > 0.005 && !b.needsDetails) && (
              <Pressable onPress={onAdjustAdvance} style={styles.advanceBanner}>
                <MaterialIcons name="account-balance-wallet" size={16} color={Colors.light.primary} />
                <ThemedText style={styles.advanceBannerText}>
                  {formatAmount(distributor.onAccountAvailable)} advance pada hai — bill me adjust karein?
                </ThemedText>
                <MaterialIcons name="chevron-right" size={16} color={Colors.light.primary} />
              </Pressable>
            )}

            <PrimaryButton title="Record Payment" icon="add-circle-outline" onPress={onRecordPayment} fullWidth />
            {onAddNonGstBill && (
              <View style={{ marginTop: 8 }}>
                <SecondaryButton title="Add Bill Without GST" icon="description" onPress={onAddNonGstBill} />
              </View>
            )}
          </Card>

          <TabBar active={activeTab} onChange={setActiveTab} />

          {activeTab === 'bills' && (
            <View style={styles.tabContent}>
              {bills.length === 0 ? (
                <ThemedText style={styles.emptyTabText}>Is distributor ka koi bill nahi hai.</ThemedText>
              ) : (
                bills.map((bill) => <BillRow key={bill.id} bill={bill} onPress={onBillPress} />)
              )}
            </View>
          )}

          {activeTab === 'payments' && (
            <View style={styles.tabContent}>
              {payments.length === 0 ? (
                <ThemedText style={styles.emptyTabText}>Koi payment nahi hai.</ThemedText>
              ) : (
                payments.map((payment) => <PaymentRow key={payment.id} payment={payment} onPress={onPaymentPress} />)
              )}
            </View>
          )}

          {activeTab === 'ledger' && (
            <View style={styles.tabContent}>
              <View style={styles.ledgerHeaderRow}>
                <View style={styles.ledgerRowLeft}>
                  <ThemedText style={styles.ledgerHeaderText}>Particulars</ThemedText>
                </View>
                <View style={styles.ledgerRowRight}>
                  <ThemedText style={styles.ledgerHeaderText}>Debit</ThemedText>
                  <ThemedText style={styles.ledgerHeaderText}>Credit</ThemedText>
                  <ThemedText style={styles.ledgerHeaderText}>Balance</ThemedText>
                </View>
              </View>
              {ledgerRows.length === 0 ? (
                <ThemedText style={styles.emptyTabText}>Abhi ledger khali hai.</ThemedText>
              ) : (
                ledgerRows.map((row, idx) => {
                  const nonGstBill = row.isNonGst ? bills.find((b) => b.id === row.billId) : null;
                  return (
                    <LedgerStatementRow
                      key={idx}
                      row={row}
                      onPress={nonGstBill && onBillPress ? () => onBillPress(nonGstBill) : undefined}
                    />
                  );
                })
              )}
            </View>
          )}

          <View style={{ minHeight: 32 }} />
        </ScrollView>

        {loading && bills.length === 0 && payments.length === 0 && ledgerRows.length === 0 && (
          <View style={[styles.loadingOverlay, styles.skeletonOverlay]}>
            <SkeletonList rows={6} />
          </View>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  safeArea: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scrollContent: { padding: 16, paddingBottom: 8 },

  headerCard: { padding: 20, marginBottom: 12 },
  headerTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  headerName: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  phoneText: { fontSize: FontSize.body, color: Colors.light.primary, fontWeight: '600' },

  outstandingBlock: {
    backgroundColor: Colors.light.surface, borderRadius: Radius.sm, padding: 16, marginBottom: 12,
    borderWidth: 1, borderColor: Colors.light.border, alignItems: 'center',
  },
  outstandingLabel: { fontSize: FontSize.small, color: Colors.light.textMuted, textTransform: 'uppercase', },
  outstandingValue: { fontSize: FontSize.title, fontWeight: '800', color: Colors.light.text, marginTop: 6 },
  overduePill: {
    flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10,
    backgroundColor: Colors.light.dangerLight, borderRadius: Radius.sm, paddingHorizontal: 10, paddingVertical: 4,
    borderWidth: 1, borderColor: Colors.light.dangerBorder,
  },
  overduePillText: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.danger },

  nonGstTag: {
    alignSelf: 'flex-start', fontSize: FontSize.small, fontWeight: '700', color: Colors.light.warning, backgroundColor: Colors.light.warningLight,
    borderRadius: Radius.sm, paddingHorizontal: 6, paddingVertical: 1, marginTop: 3, overflow: 'hidden',
  },
  needsDetailsTag: { fontSize: FontSize.small, color: Colors.light.warning, fontWeight: '600', marginTop: 2 },
  postDatedTag: { fontSize: FontSize.small, color: Colors.light.primaryDark, fontWeight: '700', marginTop: 2 },
  advanceBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.light.primaryLight,
    borderRadius: Radius.md, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: Colors.light.primaryBorder,
  },
  advanceBannerText: { flex: 1, fontSize: FontSize.body, color: Colors.light.primaryDark, fontWeight: '600' },
  openingBalanceRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 10, paddingHorizontal: 4, marginBottom: 12,
    borderBottomWidth: 1, borderBottomColor: Colors.light.lightGray,
  },
  openingBalanceLabel: { fontSize: FontSize.body, color: Colors.light.textMuted, fontWeight: '600' },
  openingBalanceValueRow: { flexDirection: 'row', alignItems: 'center' },
  openingBalanceValue: { fontSize: FontSize.body, color: Colors.light.text, fontWeight: '700' },
  openingBalanceSettled: { fontSize: FontSize.small, color: Colors.light.textMuted, marginLeft: 6 },

  tabBar: {
    flexDirection: 'row', backgroundColor: Colors.light.lightGray, borderRadius: Radius.sm, padding: 4, marginBottom: 16,
  },
  tabButton: { flex: 1, paddingVertical: 10, borderRadius: Radius.sm, alignItems: 'center' },
  tabButtonActive: {
    backgroundColor: Colors.light.card,
  },
  tabButtonText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.textMuted },
  tabButtonTextActive: { color: Colors.light.text },

  tabContent: { minHeight: 100 },
  emptyTabText: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center', paddingVertical: 32 },

  // Bills
  billCard: {
    backgroundColor: Colors.light.card, borderRadius: Radius.md, padding: 14, marginBottom: 12,
    borderWidth: 1, borderColor: Colors.light.border,
  },
  rowPressed: { opacity: 0.7 },
  billCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  billInvoice: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text, flex: 1, marginRight: 8 },
  billCardDates: { flexDirection: 'row', marginTop: 4 },
  billDateText: { fontSize: FontSize.small, color: Colors.light.textMuted, marginRight: 4 },
  billCardAmounts: { flexDirection: 'row', marginTop: 12, borderTopWidth: 1, borderTopColor: Colors.light.lightGray, paddingTop: 10 },
  billAmountBox: { flex: 1 },
  billAmountLabel: { fontSize: FontSize.small, color: Colors.light.textMuted, textTransform: 'uppercase', },
  billAmountValue: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text, marginTop: 2 },

  // Payments
  paymentCard: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.light.card, borderRadius: Radius.md, padding: 14, marginBottom: 12,
    borderWidth: 1, borderColor: Colors.light.border,
  },
  paymentIconWrap: {
    width: 40, height: 40, borderRadius: Radius.sm, backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center', alignItems: 'center', marginRight: 12,
  },
  paymentMain: { flex: 1 },
  paymentTopLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  paymentAmount: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.success },
  paymentMode: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.primary, textTransform: 'uppercase' },
  paymentMeta: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 2 },
  paymentAllocations: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 2 },
  paymentThumb: { width: 40, height: 40, borderRadius: Radius.sm, marginLeft: 10, backgroundColor: Colors.light.lightGray },
  paymentThumbPlaceholder: {
    width: 40, height: 40, borderRadius: Radius.sm, marginLeft: 10, backgroundColor: Colors.light.surface,
    justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: Colors.light.lightGray,
  },

  // Ledger statement
  ledgerHeaderRow: { flexDirection: 'row', paddingHorizontal: 4, paddingBottom: 8 },
  ledgerHeaderText: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.textMuted, textTransform: 'uppercase', },
  ledgerRow: {
    flexDirection: 'row', backgroundColor: Colors.light.card, borderRadius: Radius.md, padding: 12, marginBottom: 12,
    borderWidth: 1, borderColor: Colors.light.border,
  },
  ledgerRowLeft: { flex: 1.4, marginRight: 8 },
  ledgerRowRight: { flex: 1.6, flexDirection: 'row', justifyContent: 'space-between' },
  ledgerDate: { fontSize: FontSize.small, color: Colors.light.textMuted, marginBottom: 2 },
  ledgerParticulars: { fontSize: FontSize.small, color: Colors.light.text, fontWeight: '600' },
  ledgerAmount: { fontSize: FontSize.small, color: Colors.light.textMuted, flex: 1, textAlign: 'right' },
  ledgerDebit: { color: Colors.light.danger, fontWeight: '600' },
  ledgerCredit: { color: Colors.light.success, fontWeight: '600' },
  ledgerRunning: { fontSize: FontSize.small, color: Colors.light.text, fontWeight: '700', flex: 1, textAlign: 'right' },

  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.light.surface,
  },
  // First-load placeholder sits below the header rather than centred over everything.
  skeletonOverlay: {
    top: 120,
    justifyContent: 'flex-start',
    alignItems: 'stretch',
    backgroundColor: Colors.light.surface,
  },
}));
