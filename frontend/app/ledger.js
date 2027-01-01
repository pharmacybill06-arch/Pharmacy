import React, { useState, useCallback, useEffect } from 'react';
import { View, Modal, TextInput, Pressable, ScrollView, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { LedgerProvider, useLedger } from '@/contexts/LedgerContext';
import { DistributorProvider, useDistributors } from '@/contexts/DistributorContext';
import { billApi, ledgerApi } from '@/services/api';
import OnAccountPromptDialog from '@/components/ui/OnAccountPromptDialog';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import DateField from '@/components/ui/DateField';
import DistributorLedgerListScreen from '@/components/screens/DistributorLedgerListScreen';
import DistributorLedgerDetailScreen from '@/components/screens/DistributorLedgerDetailScreen';
import RecordPaymentScreen from '@/components/screens/RecordPaymentScreen';
import ScanPaymentScreen from '@/components/screens/ScanPaymentScreen';
import NonGstBillScreen from '@/components/screens/NonGstBillScreen';
import Toast from '@/components/ui/Toast';
import { ddmmyyyyToIso, isoToDdmmyyyy } from '@/utils/dateFormat';
import ScreenTransition, { useTransitionDirection } from '@/components/ui/ScreenTransition';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';
import { useHardwareBack } from '@/components/navigation/tabBar';



/**
 * Picker shown when "Record Payment" is triggered without a distributor pre-selected.
 */
function DistributorPickerModal({ visible, distributors, onSelect, onClose }) {
  const [query, setQuery] = useState('');
  const filtered = distributors.filter((d) => d.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.modalContainer} edges={['top', 'bottom']}>
        <AppBar title="Select Distributor" onBack={onClose} />
        <View style={styles.pickerSearchRow}>
          <MaterialIcons name="search" size={20} color={Colors.light.iconMuted} />
          <TextInput
            style={styles.pickerSearchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search distributors..."
            placeholderTextColor={Colors.light.placeholder}
            autoFocus
          />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          {filtered.map((d) => (
            <Pressable key={d.id} style={styles.pickerRow} onPress={() => onSelect(d)}>
              <View style={styles.pickerAvatar}>
                <ThemedText style={styles.pickerAvatarText}>{d.name.charAt(0).toUpperCase()}</ThemedText>
              </View>
              <ThemedText style={styles.pickerRowText}>{d.name}</ThemedText>
            </Pressable>
          ))}
          {filtered.length === 0 && (
            <ThemedText style={styles.pickerEmptyText}>Koi distributor nahi mila</ThemedText>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

/**
 * Edit distributor opening balance, with a mandatory audit note.
 */
function OpeningBalanceModal({ visible, distributor, onSave, onClose }) {
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (visible) {
      setValue(distributor?.openingBalance ? String(distributor.openingBalance) : '0');
      setNote('');
    }
  }, [visible, distributor]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.dialogCard}>
          <ThemedText style={styles.dialogTitle}>Edit Opening Balance</ThemedText>
          <ThemedText style={styles.dialogLabel}>Amount</ThemedText>
          <TextInput
            style={styles.dialogInput}
            value={value}
            onChangeText={setValue}
            keyboardType="decimal-pad"
          />
          <ThemedText style={styles.dialogLabel}>Note (reason for change)</ThemedText>
          <TextInput
            style={[styles.dialogInput, { minHeight: 60 }]}
            value={note}
            onChangeText={setNote}
            placeholder="e.g., Corrected from printed CURRANT BAL"
            placeholderTextColor={Colors.light.placeholder}
            multiline
          />
          <View style={styles.dialogButtons}>
            <Pressable style={styles.dialogCancel} onPress={onClose}>
              <ThemedText style={styles.dialogCancelText}>Cancel</ThemedText>
            </Pressable>
            <Pressable
              style={styles.dialogConfirm}
              onPress={() => onSave(parseFloat(value) || 0, note)}
            >
              <ThemedText style={styles.dialogConfirmText}>Save</ThemedText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Confirm a bill's grand total / due date (Phase 1: always manually confirmed).
 */
function BillConfirmModal({ visible, bill, onSave, onClose }) {
  const [grandTotal, setGrandTotal] = useState('');
  const [dueDate, setDueDate] = useState('');

  useEffect(() => {
    if (visible && bill) {
      setGrandTotal(bill.grandTotal != null ? String(bill.grandTotal) : '');
      setDueDate(isoToDdmmyyyy(bill.dueDate));
    }
  }, [visible, bill]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.dialogCard}>
          <ThemedText style={styles.dialogTitle}>Confirm Bill {bill?.invoiceNumber || ''}</ThemedText>
          <ThemedText style={styles.dialogLabel}>Grand Total (₹)</ThemedText>
          <TextInput
            style={styles.dialogInput}
            value={grandTotal}
            onChangeText={setGrandTotal}
            keyboardType="decimal-pad"
            placeholder="0"
          />
          <DateField label="Due Date" value={dueDate} onChange={setDueDate} />
          <View style={styles.dialogButtons}>
            <Pressable style={styles.dialogCancel} onPress={onClose}>
              <ThemedText style={styles.dialogCancelText}>Cancel</ThemedText>
            </Pressable>
            <Pressable
              style={styles.dialogConfirm}
              onPress={() => onSave({
                grandTotal: parseFloat(grandTotal) || 0,
                dueDate: ddmmyyyyToIso(dueDate),
              })}
            >
              <ThemedText style={styles.dialogConfirmText}>Save</ThemedText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function LedgerScreenContent() {
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id;

  const {
    summary,
    distributorLedger,
    isLoading,
    error,
    fetchSummary,
    fetchDistributorLedger,
    getAllocationTargets,
    uploadAttachment,
    recordPayment,
    archivePayment,
    updatePayment,
    updateOpeningBalance,
    clearError,
    clearDistributorLedger,
  } = useLedger();

  const { distributors, fetchDistributors } = useDistributors();

  const [view, setView] = useState('list'); // list | detail | pick-distributor | record | edit-payment | scan | non-gst
  const [nonGstBill, setNonGstBill] = useState(null); // Bina GST bill being edited (null = new)
  const [scanImage, setScanImage] = useState(null);
  const [scanPrefill, setScanPrefill] = useState(null);
  const [scanCache, setScanCache] = useState(null);
  const [recordingDistributor, setRecordingDistributor] = useState(null);
  const [editingPayment, setEditingPayment] = useState(null);
  const [allocationTargets, setAllocationTargets] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState({ visible: false, message: '', type: 'info', title: '' });
  const [openingBalanceModalVisible, setOpeningBalanceModalVisible] = useState(false);
  const [billModal, setBillModal] = useState(null); // bill being confirmed
  const [onAccountPrompt, setOnAccountPrompt] = useState(null); // "₹X advance pada hai…" question

  useEffect(() => {
    if (userId) {
      fetchSummary(userId);
      fetchDistributors(userId);
    }
  }, [userId, fetchSummary, fetchDistributors]);

  useEffect(() => {
    if (error) {
      showToast(error, 'error', 'Error');
      clearError();
    }
  }, [error, clearError]);

  const showToast = (message, type = 'info', title = '') => setToast({ visible: true, message, type, title });
  const hideToast = () => setToast((t) => ({ ...t, visible: false }));

  const handleBack = useCallback(() => {
    if (view === 'scan') {
      setScanImage(null);
      setScanCache(null);
      setView('list');
      return;
    }
    if (view === 'record' && scanPrefill) {
      // Back from a scanned draft returns to the scan result, not the list
      setScanPrefill(null);
      setView('scan');
      return;
    }
    if (view === 'non-gst') {
      setNonGstBill(null);
      setView('detail');
    } else if (view === 'edit-payment') {
      setEditingPayment(null);
      setView('detail');
    } else if (view === 'record') {
      setView(recordingDistributor && distributorLedger?.distributor?.id === recordingDistributor.id ? 'detail' : 'list');
    } else if (view === 'detail') {
      setView('list');
      clearDistributorLedger();
    } else {
      router.back();
    }
  }, [view, scanPrefill, recordingDistributor, distributorLedger, router, clearDistributorLedger]);

  const handleDistributorPress = useCallback(async (distributor) => {
    await fetchDistributorLedger(distributor.id);
    setView('detail');
  }, [fetchDistributorLedger]);

  const openRecordPaymentFor = useCallback(async (distributor) => {
    setRecordingDistributor(distributor);
    const targets = await getAllocationTargets(distributor.id);
    setAllocationTargets(targets);
    setView('record');
  }, [getAllocationTargets]);

  const handleRecordPaymentFromList = useCallback(() => {
    setView('pick-distributor');
  }, []);

  const handleRecordPaymentFromDetail = useCallback(() => {
    if (distributorLedger?.distributor) {
      openRecordPaymentFor(distributorLedger.distributor);
    }
  }, [distributorLedger, openRecordPaymentFor]);

  const handlePickDistributor = useCallback((distributor) => {
    openRecordPaymentFor(distributor);
  }, [openRecordPaymentFor]);

  const handleScanContinue = useCallback(async (distributor, prefill) => {
    setScanPrefill(prefill);
    await openRecordPaymentFor(distributor);
  }, [openRecordPaymentFor]);

  const handleSavePayment = useCallback(async (data) => {
    try {
      const response = await recordPayment(userId, recordingDistributor.id, data);
      setScanPrefill(null);
      setScanImage(null);
      setScanCache(null);
      if (response.duplicateWarning) {
        showToast('Save ho gaya. Is distributor ka isi amount aur date ka ek payment pehle se hai.', 'warning', 'Possible Duplicate');
      } else {
        showToast('Payment save ho gaya', 'success', 'Saved');
      }
      await fetchSummary(userId);
      if (distributorLedger?.distributor?.id === recordingDistributor.id) {
        setView('detail');
      } else {
        await fetchDistributorLedger(recordingDistributor.id);
        setView('detail');
      }
    } catch (err) {
      // Same UPI transaction id already exists but is archived: offer to bring it back
      // instead of a dead-end "already recorded".
      if (err.code === 'ARCHIVED_DUPLICATE_TRANSACTION' && err.details?.existingPaymentId) {
        Alert.alert(
          'Payment Is Archived',
          'Ye payment archive me hai, wapas laayein?',
          [
            { text: 'No', style: 'cancel' },
            {
              text: 'Restore',
              onPress: async () => {
                try {
                  await ledgerApi.unarchivePayment(err.details.existingPaymentId);
                  setScanPrefill(null);
                  setScanImage(null);
                  setScanCache(null);
                  showToast('Payment wapas aa gayi. Allocation badalni ho to payment pe tap karein.', 'success', 'Restored');
                  await fetchSummary(userId);
                  await fetchDistributorLedger(recordingDistributor.id);
                  setView('detail');
                } catch (restoreErr) {
                  showToast(restoreErr.message || 'Restore nahi ho payi', 'error', 'Error');
                }
              },
            },
          ]
        );
        return;
      }
      showToast(
        err.message || 'Payment save nahi hua',
        'error',
        err.message?.includes('already recorded') ? 'Duplicate Payment' : 'Error'
      );
    }
  }, [recordPayment, userId, recordingDistributor, fetchSummary, distributorLedger, fetchDistributorLedger]);

  const handleUploadAttachment = useCallback(async (uid, uri, mimeType) => {
    return uploadAttachment(uid, uri, mimeType);
  }, [uploadAttachment]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchSummary(userId);
    setRefreshing(false);
  }, [userId, fetchSummary]);

  const handleEditOpeningBalance = useCallback(() => setOpeningBalanceModalVisible(true), []);

  const handleSaveOpeningBalance = useCallback(async (amount, note) => {
    try {
      await updateOpeningBalance(distributorLedger.distributor.id, { openingBalance: amount, note });
      setOpeningBalanceModalVisible(false);
      showToast('Opening balance update ho gaya', 'success', 'Saved');
      await fetchSummary(userId);
    } catch (err) {
      showToast(err.message || 'Opening balance update nahi hua', 'error', 'Error');
    }
  }, [updateOpeningBalance, distributorLedger, fetchSummary, userId]);

  // Bina GST bills open their own add/edit screen (no items); pakka bills keep the modal.
  const handleBillPress = useCallback((bill) => {
    if (bill.isNonGst) {
      setNonGstBill(bill);
      setView('non-gst');
      return;
    }
    setBillModal(bill);
  }, []);

  const handleAddNonGstBill = useCallback(() => {
    setNonGstBill(null);
    setView('non-gst');
  }, []);

  const handleNonGstSaved = useCallback(async (res) => {
    const wasEdit = !!nonGstBill;
    setNonGstBill(null);
    setView('detail');
    showToast(
      wasEdit
        ? (res?.released > 0 ? `Saved. ₹${res.released.toLocaleString('en-IN')} advance me gaya.` : 'Bill Updated')
        : `Bina GST bill ${res?.bill?.invoiceNumber || ''} jud gaya`,
      'success',
      'Saved'
    );
    // Advance pada hai? Only ask, never adjust on its own.
    if (res?.onAccountPrompt) setOnAccountPrompt(res.onAccountPrompt);
    await fetchDistributorLedger(distributorLedger.distributor.id);
    await fetchSummary(userId);
  }, [nonGstBill, distributorLedger, fetchDistributorLedger, fetchSummary, userId]);

  const handleNonGstArchived = useCallback(async (res) => {
    setNonGstBill(null);
    setView('detail');
    showToast(
      res?.released > 0 ? `Archive ho gaya. ₹${res.released.toLocaleString('en-IN')} advance me gaya.` : 'Archived',
      'success',
      'Archived'
    );
    await fetchDistributorLedger(distributorLedger.distributor.id);
    await fetchSummary(userId);
  }, [distributorLedger, fetchDistributorLedger, fetchSummary, userId]);

  const handleSaveBill = useCallback(async (data) => {
    try {
      const res = await billApi.updateBill(billModal.id, data);
      setBillModal(null);
      showToast('Bill update ho gaya', 'success', 'Saved');
      // Completing a "Needs details" bill: ask about advance money, never auto-adjust
      if (res?.onAccountPrompt) setOnAccountPrompt(res.onAccountPrompt);
      await fetchDistributorLedger(distributorLedger.distributor.id);
      await fetchSummary(userId);
    } catch (err) {
      showToast(err.message || 'Bill update nahi hua', 'error', 'Error');
    }
  }, [billModal, fetchDistributorLedger, distributorLedger, fetchSummary, userId]);

  // Advance banner: offer the oldest open, complete bill. Still only a question.
  const handleAdjustAdvance = useCallback(async () => {
    const bill = (distributorLedger?.bills || []).find((b) => b.balance > 0.005 && !b.needsDetails);
    if (!bill) return;
    try {
      const { prompt } = await ledgerApi.getOnAccountPrompt(bill.id);
      if (prompt) setOnAccountPrompt(prompt);
    } catch (err) {
      showToast(err.message || 'Advance check nahi ho paya', 'error', 'Error');
    }
  }, [distributorLedger]);

  const handleOnAccountDone = useCallback(async ({ applied, error }) => {
    setOnAccountPrompt(null);
    if (error) {
      showToast(error.message || 'Advance adjust nahi ho paya', 'error', 'Error');
      return;
    }
    if (applied > 0) {
      showToast(`₹${applied.toLocaleString('en-IN')} advance adjust ho gaya`, 'success', 'Advance');
      if (distributorLedger?.distributor?.id) await fetchDistributorLedger(distributorLedger.distributor.id);
      await fetchSummary(userId);
    }
  }, [distributorLedger, fetchDistributorLedger, fetchSummary, userId]);

  /** Tapping a payment opens it in the same form that created it, pre-filled. */
  const handlePaymentPress = useCallback((payment) => {
    setEditingPayment(payment);
    setView('edit-payment');
  }, []);

  const handleUpdatePayment = useCallback(async (data) => {
    if (!editingPayment) return;
    try {
      await updatePayment(editingPayment.id, data, distributorLedger?.distributor?.id);
      showToast('Payment update ho gaya', 'success', 'Saved');
      setEditingPayment(null);
      setView('detail');
      await fetchSummary(userId);
    } catch (err) {
      showToast(err.message || 'Payment update nahi hua', 'error', 'Error');
    }
  }, [updatePayment, editingPayment, distributorLedger, fetchSummary, userId]);

  /**
   * Archiving is destructive and cannot be undone from here, so it keeps a confirm step
   * — but it is now reached from the payment's own page rather than being the only
   * thing an Alert offered.
   */
  const handleArchivePayment = useCallback((payment) => {
    Alert.alert(
      'Archive Payment?',
      `₹${payment.amount} khata se hat jayega. Archive kiya payment baad me wapas la sakte hain.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: async () => {
            try {
              await archivePayment(payment.id, distributorLedger?.distributor?.id);
              showToast('Payment archive ho gaya', 'success', 'Archived');
              setEditingPayment(null);
              setView('detail');
              await fetchSummary(userId);
            } catch (err) {
              showToast(err.message || 'Payment archive nahi hua', 'error', 'Error');
            }
          },
        },
      ]
    );
  }, [archivePayment, distributorLedger, fetchSummary, userId]);

  // How deep the current in-place view is: list 0, detail 1, edit 2+.
  const transition = useTransitionDirection((view === 'edit-payment' && editingPayment) || view === 'record' || view === 'non-gst' ? 2 : view === 'detail' || view === 'scan' ? 1 : 0);
  // Phone back does what the back arrow on screen does, instead of leaving the whole route
  useHardwareBack(['detail', 'scan', 'record', 'edit-payment', 'non-gst'].includes(view) ? handleBack : null);

  if (view === 'non-gst' && distributorLedger?.distributor) {
    return (
      <ScreenTransition key={nonGstBill ? `non-gst-${nonGstBill.id}` : 'non-gst-new'} direction={transition}>
        <NonGstBillScreen
          distributor={distributorLedger.distributor}
          userId={userId}
          existingBill={nonGstBill}
          onBack={handleBack}
          onSaved={handleNonGstSaved}
          onArchived={handleNonGstArchived}
        />
        <Toast {...toast} onHide={hideToast} />
      </ScreenTransition>
    );
  }

  if (view === 'edit-payment' && editingPayment) {
    return (
      <ScreenTransition key="edit-payment" direction={transition}>
        <RecordPaymentScreen
          distributor={distributorLedger?.distributor}
          userId={userId}
          allocationTargets={allocationTargets}
          existingPayment={editingPayment}
          onBack={handleBack}
          onSave={handleUpdatePayment}
          onArchive={handleArchivePayment}
          onUploadAttachment={handleUploadAttachment}
          isLoading={isLoading}
        />
        <Toast {...toast} onHide={hideToast} />
      </ScreenTransition>
    );
  }

  if (view === 'scan') {
    return (
      <ScreenTransition key="scan" direction={transition}>
        <ScanPaymentScreen
          userId={userId}
          imageUri={scanImage?.uri || null}
          mimeType={scanImage?.mimeType}
          distributors={distributors}
          onBack={handleBack}
          onContinue={handleScanContinue}
          cached={scanCache}
          onScanned={setScanCache}
        />
        <Toast {...toast} onHide={hideToast} />
      </ScreenTransition>
    );
  }

  if (view === 'record') {
    return (
      <ScreenTransition key={scanPrefill ? 'record-scan' : 'record'} direction={transition}>
        <RecordPaymentScreen
          distributor={recordingDistributor}
          prefill={scanPrefill}
          userId={userId}
          allocationTargets={allocationTargets}
          onBack={handleBack}
          onSave={handleSavePayment}
          onUploadAttachment={handleUploadAttachment}
          isLoading={isLoading}
        />
        <Toast {...toast} onHide={hideToast} />
      </ScreenTransition>
    );
  }

  if (view === 'detail') {
    return (
      <ScreenTransition key="detail" direction={transition}>
        <DistributorLedgerDetailScreen
          distributor={distributorLedger?.distributor}
          bills={distributorLedger?.bills || []}
          payments={distributorLedger?.payments || []}
          ledgerRows={distributorLedger?.ledgerRows || []}
          onBack={handleBack}
          onRecordPayment={handleRecordPaymentFromDetail}
          onAddNonGstBill={handleAddNonGstBill}
          onAdjustAdvance={handleAdjustAdvance}
          onBillPress={handleBillPress}
          onPaymentPress={handlePaymentPress}
          onEditOpeningBalance={handleEditOpeningBalance}
          loading={isLoading}
        />
        <OpeningBalanceModal
          visible={openingBalanceModalVisible}
          distributor={distributorLedger?.distributor}
          onSave={handleSaveOpeningBalance}
          onClose={() => setOpeningBalanceModalVisible(false)}
        />
        <BillConfirmModal
          visible={!!billModal}
          bill={billModal}
          onSave={handleSaveBill}
          onClose={() => setBillModal(null)}
        />
        <OnAccountPromptDialog prompt={onAccountPrompt} onDone={handleOnAccountDone} />
        <Toast {...toast} onHide={hideToast} />
      </ScreenTransition>
    );
  }

  return (
    <ScreenTransition key="list" direction={transition}>
      <DistributorLedgerListScreen
        distributors={summary.distributors}
        totalOutstanding={summary.totalOutstanding}
        totalOverdue={summary.totalOverdue}
        onBack={() => router.back()}
        onDistributorPress={handleDistributorPress}
        onRecordPayment={handleRecordPaymentFromList}
        onScanScreenshot={() => { setScanImage(null); setScanPrefill(null); setScanCache(null); setView('scan'); }}
        loading={isLoading}
        refreshing={refreshing}
        onRefresh={handleRefresh}
      />
      <DistributorPickerModal
        visible={view === 'pick-distributor'}
        distributors={distributors}
        onSelect={handlePickDistributor}
        onClose={() => setView('list')}
      />
      <Toast {...toast} onHide={hideToast} />
    </ScreenTransition>
  );
}

export default function LedgerScreen() {
  return (
    <LedgerProvider>
      <DistributorProvider>
        <LedgerScreenContent />
      </DistributorProvider>
    </LedgerProvider>
  );
}

const styles = themedStyles(() => ({
  modalContainer: { flex: 1, backgroundColor: Colors.light.surface },
  pickerSearchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.light.card,
    marginHorizontal: 16, marginTop: 16, paddingHorizontal: 14, borderRadius: Radius.sm,
    borderWidth: 1, borderColor: Colors.light.border,
  },
  pickerSearchInput: { flex: 1, paddingVertical: 12, fontSize: FontSize.body, color: Colors.light.text },
  pickerRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.light.card, borderRadius: Radius.md,
    padding: 14, marginBottom: 12, borderWidth: 1, borderColor: Colors.light.border,
  },
  pickerAvatar: {
    width: 36, height: 36, borderRadius: Radius.sm, backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center', alignItems: 'center', marginRight: 12,
  },
  pickerAvatarText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.primary },
  pickerRowText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text },
  pickerEmptyText: { textAlign: 'center', color: Colors.light.textMuted, marginTop: 32 },

  overlay: { flex: 1, backgroundColor: Colors.light.overlay, justifyContent: 'center', alignItems: 'center', padding: 24 },
  dialogCard: { backgroundColor: Colors.light.card, borderRadius: Radius.md, padding: 22, width: '100%', maxWidth: 380 },
  dialogTitle: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, marginBottom: 16 },
  dialogLabel: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted, marginBottom: 6, textTransform: 'uppercase', },
  dialogInput: {
    backgroundColor: Colors.light.surface, borderWidth: 1.5, borderColor: Colors.light.border, borderRadius: Radius.sm,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: FontSize.body, color: Colors.light.text, marginBottom: 14,
  },
  dialogButtons: { flexDirection: 'row', gap: 12, marginTop: 4 },
  dialogCancel: { flex: 1, paddingVertical: 12, borderRadius: Radius.md, alignItems: 'center', backgroundColor: Colors.light.lightGray },
  dialogCancelText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.textMuted },
  dialogConfirm: { flex: 1, paddingVertical: 12, borderRadius: Radius.md, alignItems: 'center', backgroundColor: Colors.light.primary },
  dialogConfirmText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.white },
}));
