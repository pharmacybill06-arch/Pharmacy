import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  ScrollView,
  Pressable,
  Modal,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import PrimaryButton from '@/components/ui/PrimaryButton';
import SecondaryButton from '@/components/ui/SecondaryButton';
import DateField from '@/components/ui/DateField';
import DistributorAutocomplete from '@/components/ui/DistributorAutocomplete';
import ProductAutocomplete from '@/components/ui/ProductAutocomplete';
import { billApi } from '@/services/api';
import { ddmmyyyyToIso, formatDDMMYYYY, isoToDdmmyyyy } from '@/utils/dateFormat';
import { useToast } from '@/contexts/ToastContext';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';



/**
 * Quick date-fix modal — the fastest path for the most common real-world edit.
 * Single field, one save button.
 */
function QuickDateModal({ visible, label, value, onClose, onSave, saving }) {
  const [local, setLocal] = useState(value || '');
  useEffect(() => { if (visible) setLocal(value || ''); }, [visible, value]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalKeyboardView} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.modalOverlay} onPress={onClose}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>Fix {label}</ThemedText>
              <Pressable onPress={onClose} hitSlop={8}>
                <MaterialIcons name="close" size={24} color={Colors.light.textMuted} />
              </Pressable>
            </View>
            <DateField label={label} value={local} onChange={setLocal} />
            <PrimaryButton
              title={saving ? 'Saving…' : 'Save'}
              onPress={() => onSave(local)}
              disabled={saving || !local}
            />
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Header edit modal — invoice number, invoice date, due date, distributor.
 */
function HeaderEditModal({ visible, bill, userId, onClose, onSave, saving }) {
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [distributor, setDistributor] = useState(null);

  useEffect(() => {
    if (visible) {
      setInvoiceNumber(bill?.invoiceNumber || '');
      setInvoiceDate(isoToDdmmyyyy(bill?.invoiceDate));
      setDueDate(isoToDdmmyyyy(bill?.dueDate));
      setDistributor(bill?.distributor || null);
    }
  }, [visible, bill]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalKeyboardView} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.modalOverlay} onPress={onClose}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>Edit Bill Details</ThemedText>
              <Pressable onPress={onClose} hitSlop={8}>
                <MaterialIcons name="close" size={24} color={Colors.light.textMuted} />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <ThemedText style={styles.fieldLabel}>Invoice Number</ThemedText>
              <TextInput
                style={styles.textInput}
                value={invoiceNumber}
                onChangeText={setInvoiceNumber}
                placeholder="Invoice #"
                placeholderTextColor={Colors.light.placeholder}
              />

              <DateField label="Invoice Date" value={invoiceDate} onChange={setInvoiceDate} />
              <DateField label="Due Date" value={dueDate} onChange={setDueDate} />

              <ThemedText style={styles.fieldLabel}>Distributor</ThemedText>
              <DistributorAutocomplete
                userId={userId}
                value={distributor?.name || ''}
                onChangeText={() => {}}
                onDistributorSelect={setDistributor}
                selectedDistributor={distributor}
              />

              <PrimaryButton
                title={saving ? 'Saving…' : 'Save Changes'}
                onPress={() =>
                  onSave({
                    invoiceNumber,
                    invoiceDate: ddmmyyyyToIso(invoiceDate),
                    dueDate: ddmmyyyyToIso(dueDate),
                    distributorId: distributor?.id || null,
                  })
                }
                disabled={saving}
              />
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Line-item edit modal — product (search to re-link to a different catalog entry),
 * batch number, expiry, quantity, MRP, rate. Product/qty/batch edits are stock-aware
 * server-side (move/propagate on the linked ProductBatch, warn on negative stock).
 */
function ItemEditModal({ visible, item, userId, onClose, onSave, saving }) {
  const [itemName, setItemName] = useState('');
  const [productId, setProductId] = useState(null);
  const [batchNumber, setBatchNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [quantity, setQuantity] = useState('');
  const [mrp, setMrp] = useState('');
  const [rate, setRate] = useState('');

  useEffect(() => {
    if (visible && item) {
      setItemName(item.itemName || item.name || '');
      setProductId(item.productId || null);
      setBatchNumber(item.batchNumber || '');
      setExpiryDate(item.expiryDate || '');
      setQuantity(item.quantity?.toString() || '');
      setMrp(item.mrp?.toString() || '');
      setRate(item.rate?.toString() || '');
    }
  }, [visible, item]);

  if (!item) return null;

  const handleProductSelect = (product, autofill) => {
    setItemName(autofill.name);
    setProductId(product.id);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalKeyboardView} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.modalOverlay} onPress={onClose}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>{item.name}</ThemedText>
              <Pressable onPress={onClose} hitSlop={8}>
                <MaterialIcons name="close" size={24} color={Colors.light.textMuted} />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <ThemedText style={styles.fieldLabel}>Product</ThemedText>
              <ProductAutocomplete
                userId={userId}
                value={itemName}
                onChangeText={setItemName}
                onProductSelect={handleProductSelect}
                placeholder="Search product"
              />
              {productId && productId !== item.productId && (
                <View style={styles.editWarningBox}>
                  <MaterialIcons name="swap-horiz" size={16} color={Colors.light.primary} />
                  <ThemedText style={[styles.editWarningText, { color: Colors.light.primary }]}>
                    Is line ka stock naye product me chala jayega.
                  </ThemedText>
                </View>
              )}

              <ThemedText style={styles.fieldLabel}>Batch Number</ThemedText>
              <TextInput style={styles.textInput} value={batchNumber} onChangeText={setBatchNumber} placeholder="Batch" placeholderTextColor={Colors.light.placeholder} />

              <ThemedText style={styles.fieldLabel}>Expiry (MM/YY)</ThemedText>
              <TextInput style={styles.textInput} value={expiryDate} onChangeText={setExpiryDate} placeholder="MM/YY" placeholderTextColor={Colors.light.placeholder} />

              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.fieldLabel}>Quantity</ThemedText>
                  <TextInput style={styles.textInput} value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.fieldLabel}>MRP</ThemedText>
                  <TextInput style={styles.textInput} value={mrp} onChangeText={setMrp} keyboardType="decimal-pad" />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.fieldLabel}>Rate</ThemedText>
                  <TextInput style={styles.textInput} value={rate} onChangeText={setRate} keyboardType="decimal-pad" />
                </View>
              </View>

              <View style={styles.editWarningBox}>
                <MaterialIcons name="info-outline" size={16} color={Colors.light.textMuted} />
                <ThemedText style={styles.editWarningText}>
                  Batch, expiry ya qty badalne par stock apne aap theek ho jata hai.
                </ThemedText>
              </View>

              <PrimaryButton
                title={saving ? 'Saving…' : 'Save Changes'}
                onPress={() => onSave({
                  name: itemName,
                  ...(productId !== item.productId && { productId }),
                  batchNumber,
                  expiryDate,
                  quantity,
                  mrp,
                  rate,
                })}
                disabled={saving}
              />
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * History modal — before/after audit trail (header + item edits), newest first.
 */
function HistoryModal({ visible, history, onClose }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.modalHeader}>
            <ThemedText style={styles.modalTitle}>Edit History</ThemedText>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={24} color={Colors.light.textMuted} />
            </Pressable>
          </View>
          <ScrollView style={{ maxHeight: 400 }}>
            {history.length === 0 && (
              <ThemedText style={styles.emptyHistoryText}>Abhi tak koi badlav nahi hua.</ThemedText>
            )}
            {history.map((h) => (
              <View key={h.id} style={styles.historyRow}>
                <View style={styles.historyRowTop}>
                  <ThemedText style={styles.historyField}>
                    {h.billItem ? `${h.billItem.name} · ` : ''}{h.field}
                  </ThemedText>
                  <ThemedText style={styles.historyDate}>
                    {formatDDMMYYYY(h.editedAt)}
                  </ThemedText>
                </View>
                <ThemedText style={styles.historyChange} numberOfLines={2}>
                  {h.oldValue || '(empty)'} → {h.newValue || '(empty)'}
                </ThemedText>
                {h.note && <ThemedText style={styles.historyNote}>{h.note}</ThemedText>}
              </View>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * Item Row Component — tappable to edit
 */
const ItemRow = ({ item, onPress }) => (
  <Pressable style={styles.itemRow} onPress={() => onPress(item)}>
    <View style={styles.itemLeft}>
      <ThemedText style={styles.itemName}>{item.itemName || item.name}</ThemedText>
      <ThemedText style={styles.itemMeta}>
        {item.quantity} × ₹{item.rate}{item.batchNumber ? ` · Batch ${item.batchNumber}` : ''}
      </ThemedText>
    </View>
    <ThemedText style={styles.itemTotal}>₹{item.itemTotal}</ThemedText>
    <MaterialIcons name="chevron-right" size={16} color={Colors.light.textMuted} />
  </Pressable>
);

/**
 * Total Row Component
 */
const TotalRow = ({ label, value, isGrandTotal = false }) => (
  <View style={styles.totalRow}>
    <ThemedText
      style={[styles.totalLabel, isGrandTotal && styles.grandTotalLabel]}
    >
      {label}
    </ThemedText>
    <ThemedText
      style={[styles.totalValue, isGrandTotal && styles.grandTotalValue]}
    >
      ₹{value}
    </ThemedText>
  </View>
);

/**
 * BillDetailsScreen
 * Shows complete bill information with breakdown, plus whole-bill edit: header fields
 * (invoice #, invoice date, due date, distributor) and per-line batch/expiry/qty/rate,
 * every edit audit-logged. Date correction (the most common real-world edit) has a
 * dedicated one-tap fast path.
 */
export default function BillDetailsScreen({
  bill,
  userId,
  onBack,
  onShare,
  onExportPdf,
  onEdit,
  onRefresh,
}) {
  const toast = useToast();
  const [currentBill, setCurrentBill] = useState(bill);
  const insets = useSafeAreaInsets();
  const [quickDateModal, setQuickDateModal] = useState({ visible: false, field: null, label: '' });
  const [headerModalVisible, setHeaderModalVisible] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [historyModalVisible, setHistoryModalVisible] = useState(false);
  const [history, setHistory] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setCurrentBill(bill); }, [bill]);

  // The bill list this screen is usually opened from returns a trimmed item shape
  // (no rate/mrp/itemTotal) — always load the full record so editing has real values.
  useEffect(() => {
    if (!bill?.id) return;
    billApi.getBillById(bill.id).then((res) => setCurrentBill(res.bill)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bill?.id]);

  const refetchAfterEdit = useCallback(async () => {
    try {
      const res = await billApi.getBillById(currentBill.id);
      setCurrentBill(res.bill);
      onRefresh?.(res.bill);
    } catch (err) {
      // Non-fatal — local optimistic state stays if refetch fails
    }
  }, [currentBill?.id, onRefresh]);

  if (!currentBill) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <AppBar title="Bill Details" onBack={onBack} />
          <View style={styles.emptyContainer}>
            <ThemedText style={styles.emptyText}>Bill nahi mila</ThemedText>
          </View>
        </SafeAreaView>
      </ThemedView>
    );
  }

  const getPaymentVariant = (type) => {
    if (type?.toLowerCase() === 'credit') return 'credit';
    if (type?.toLowerCase() === 'cash') return 'cash';
    return 'default';
  };

  const handleQuickDateSave = async (value) => {
    setSaving(true);
    try {
      const result = await billApi.updateBillHeader(currentBill.id, {
        [quickDateModal.field]: ddmmyyyyToIso(value),
      });
      setQuickDateModal({ visible: false, field: null, label: '' });
      await refetchAfterEdit();
      if (result.warnings?.length) toast.warning(result.warnings.join('\n'));
    } catch (err) {
      toast.error(err.message || 'Date save nahi hui.');
    } finally {
      setSaving(false);
    }
  };

  const handleHeaderSave = async (changes) => {
    setSaving(true);
    try {
      await billApi.updateBillHeader(currentBill.id, changes);
      setHeaderModalVisible(false);
      await refetchAfterEdit();
    } catch (err) {
      toast.error(err.message || 'Badlav save nahi hue.');
    } finally {
      setSaving(false);
    }
  };

  const handleItemSave = async (changes) => {
    setSaving(true);
    try {
      const result = await billApi.updateBillItemFields(editingItem.id, changes);
      setEditingItem(null);
      await refetchAfterEdit();
      if (result.warnings?.length) {
        toast.warning(result.warnings.join('\n'));
      }
    } catch (err) {
      toast.error(err.message || 'Item save nahi hua.');
    } finally {
      setSaving(false);
    }
  };

  const openHistory = async () => {
    try {
      const res = await billApi.getBillEditHistory(currentBill.id);
      setHistory(res.history || []);
      setHistoryModalVisible(true);
    } catch (err) {
      toast.error('Edit history load nahi hui.');
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar
          title="Bill Details"
          onBack={onBack}
          rightIcon="share"
          onRightPress={onShare}
        />

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Summary Card */}
          <Card style={styles.summaryCard}>
            <ThemedText style={styles.amountLarge}>
              ₹{currentBill.grandTotal || currentBill.totalAmount || '0'}
            </ThemedText>
            <View style={styles.paymentTypeContainer}>
              <Chip
                label={currentBill.paymentType || 'Cash'}
                variant={getPaymentVariant(currentBill.paymentType)}
              />
            </View>

            <View style={styles.summaryDivider} />

            <View style={styles.summaryInfo}>
              <View style={styles.summaryRow}>
                <MaterialIcons name="store" size={16} color={Colors.light.textMuted} />
                <ThemedText style={styles.summaryLabel}>
                  {currentBill.distributor?.name || currentBill.pharmacyName || 'Unknown Pharmacy'}
                </ThemedText>
              </View>

              <View style={styles.summaryRow}>
                <MaterialIcons name="receipt-long" size={16} color={Colors.light.textMuted} />
                <ThemedText style={styles.summaryMeta}>
                  Invoice #{currentBill.invoiceNumber || 'N/A'}
                </ThemedText>
              </View>

              {/* Invoice date — the date the DISTRIBUTOR put on the bill. Labelled, and
                  never silently replaced by the upload date: a bill whose date could not
                  be read says so, so it can be corrected with the pencil. */}
              <View style={styles.summaryRow}>
                <MaterialIcons name="event" size={16} color={Colors.light.textMuted} />
                <ThemedText style={styles.summaryMetaLabel}>Invoice date</ThemedText>
                <ThemedText
                  style={[
                    styles.summaryMeta,
                    !currentBill.invoiceDate && styles.summaryMetaMissing,
                  ]}
                >
                  {isoToDdmmyyyy(currentBill.invoiceDate) || 'Tap to add'}
                </ThemedText>
                <Pressable
                  hitSlop={8}
                  style={styles.quickEditPencil}
                  onPress={() =>
                    setQuickDateModal({ visible: true, field: 'invoiceDate', label: 'Invoice Date' })
                  }
                >
                  <MaterialIcons name="edit" size={16} color={Colors.light.primary} />
                </Pressable>
              </View>

              {/* Added to app — when this bill was scanned/imported. A different fact
                  from the invoice date, so it gets its own labelled row rather than
                  standing in for one. */}
              <View style={styles.summaryRow}>
                <MaterialIcons name="cloud-upload" size={16} color={Colors.light.iconMuted} />
                <ThemedText style={styles.summaryMetaLabel}>Added to app</ThemedText>
                <ThemedText style={[styles.summaryMeta, styles.summaryMetaSubtle]}>
                  {formatDDMMYYYY(currentBill.createdAt) || '—'}
                </ThemedText>
              </View>

              {currentBill.dueDate && (
                <View style={styles.summaryRow}>
                  <MaterialIcons name="alarm" size={16} color={Colors.light.textMuted} />
                  <ThemedText style={styles.summaryMetaLabel}>Due date</ThemedText>
                  <ThemedText style={styles.summaryMeta}>
                    {isoToDdmmyyyy(currentBill.dueDate)}
                  </ThemedText>
                  <Pressable
                    hitSlop={8}
                    style={styles.quickEditPencil}
                    onPress={() => setQuickDateModal({ visible: true, field: 'dueDate', label: 'Due Date' })}
                  >
                    <MaterialIcons name="edit" size={16} color={Colors.light.primary} />
                  </Pressable>
                </View>
              )}
            </View>

            <Pressable style={styles.editDetailsLink} onPress={() => setHeaderModalVisible(true)}>
              <ThemedText style={styles.editDetailsLinkText}>Edit Bill Details</ThemedText>
            </Pressable>
          </Card>

          {/* Items Breakdown Card */}
          {currentBill.items && currentBill.items.length > 0 && (
            <Card style={styles.itemsCard}>
              <View style={styles.cardHeaderRow}>
                <MaterialIcons name="format-list-bulleted" size={20} color={Colors.light.primary} />
                <ThemedText style={styles.cardTitle}>Items</ThemedText>
                <ThemedText style={styles.cardHeaderHint}>Tap to edit</ThemedText>
              </View>

              <View style={styles.itemsList}>
                {currentBill.items.map((item, index) => (
                  <ItemRow key={item.id || index} item={item} onPress={setEditingItem} />
                ))}
              </View>
            </Card>
          )}

          {/* Totals Card */}
          <Card style={styles.totalsCard}>
            <View style={styles.cardHeaderRow}>
              <MaterialIcons name="calculate" size={20} color={Colors.light.primary} />
              <ThemedText style={styles.cardTitle}>Totals</ThemedText>
            </View>

            <View style={styles.totalsBreakdown}>
              <TotalRow label="Subtotal" value={currentBill.subtotal || 0} />
              {currentBill.discount > 0 && (
                <TotalRow label="Discount" value={currentBill.discount} />
              )}
              {currentBill.cgst > 0 && <TotalRow label="CGST" value={currentBill.cgst} />}
              {currentBill.sgst > 0 && <TotalRow label="SGST" value={currentBill.sgst} />}
              {currentBill.roundOff !== 0 && (
                <TotalRow label="Round Off" value={currentBill.roundOff} />
              )}

              <View style={styles.grandTotalDivider} />

              <TotalRow
                label="Grand Total"
                value={currentBill.grandTotal || 0}
                isGrandTotal
              />
            </View>
          </Card>

          <Pressable style={styles.historyLink} onPress={openHistory}>
            <MaterialIcons name="schedule" size={16} color={Colors.light.textMuted} />
            <ThemedText style={styles.historyLinkText}>View Edit History</ThemedText>
          </Pressable>

          {/* Bottom Spacer for Sticky Actions */}
          <View style={styles.bottomSpacer} />
        </ScrollView>

        {/* Sticky Bottom Actions */}
        <View style={[styles.stickyActions, { paddingBottom: 16 + insets.bottom }]}>
          <PrimaryButton
            title="Export PDF"
            icon="file-download"
            onPress={onExportPdf}
          />

          <View style={styles.buttonSpacer} />

          <SecondaryButton
            title="Full Edit"
            icon="edit"
            onPress={() => onEdit?.(currentBill)}
          />
        </View>

        <QuickDateModal
          visible={quickDateModal.visible}
          label={quickDateModal.label}
          value={isoToDdmmyyyy(currentBill[quickDateModal.field])}
          onClose={() => setQuickDateModal({ visible: false, field: null, label: '' })}
          onSave={handleQuickDateSave}
          saving={saving}
        />
        <HeaderEditModal
          visible={headerModalVisible}
          bill={currentBill}
          userId={userId}
          onClose={() => setHeaderModalVisible(false)}
          onSave={handleHeaderSave}
          saving={saving}
        />
        <ItemEditModal
          visible={!!editingItem}
          item={editingItem}
          userId={userId}
          onClose={() => setEditingItem(null)}
          onSave={handleItemSave}
          saving={saving}
        />
        <HistoryModal
          visible={historyModalVisible}
          history={history}
          onClose={() => setHistoryModalVisible(false)}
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
  scrollContent: {
    padding: 16,
    paddingBottom: 160,
  },
  summaryCard: {
    marginBottom: 12,
    alignItems: 'center',
  },
  amountLarge: {
    fontSize: FontSize.title,
    fontWeight: '900',
    color: Colors.light.text,
    marginBottom: 12,
  },
  paymentTypeContainer: {
    marginBottom: 16,
  },
  summaryDivider: {
    width: '100%',
    height: 1,
    backgroundColor: Colors.light.border,
    marginBottom: 16,
  },
  summaryInfo: {
    width: '100%',
    gap: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryLabel: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
  },
  summaryMeta: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  // Fixed-width label so the two date rows line up under each other.
  summaryMetaLabel: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
    width: 86,
  },
  // A missing invoice date is a prompt to fix it, not a neutral blank.
  summaryMetaMissing: {
    color: Colors.light.warning,
    fontStyle: 'italic',
  },
  // The upload date is context, not the headline fact.
  summaryMetaSubtle: {
    color: Colors.light.textMuted,
    fontWeight: '500',
  },
  quickEditPencil: {
    backgroundColor: Colors.light.primaryLight,
    borderRadius: Radius.sm,
    padding: 4,
  },
  editDetailsLink: {
    marginTop: 14,
    paddingVertical: 6,
  },
  editDetailsLinkText: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  itemsCard: {
    marginBottom: 12,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  cardTitle: {
    fontSize: FontSize.body,
    fontWeight: '800',
    color: Colors.light.text,
  },
  cardHeaderHint: {
    marginLeft: 'auto',
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  itemsList: {
    gap: 12,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.lightGray,
    gap: 8,
  },
  itemLeft: {
    flex: 1,
    marginRight: 12,
  },
  itemName: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
    marginBottom: 4,
  },
  itemMeta: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  itemTotal: {
    fontSize: FontSize.body,
    fontWeight: '800',
    color: Colors.light.text,
  },
  totalsCard: {
    marginBottom: 12,
  },
  totalsBreakdown: {
    gap: 10,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  totalLabel: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  totalValue: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.text,
  },
  grandTotalDivider: {
    height: 1,
    backgroundColor: Colors.light.border,
    marginVertical: 4,
  },
  grandTotalLabel: {
    fontSize: FontSize.heading,
    fontWeight: '800',
    color: Colors.light.text,
  },
  grandTotalValue: {
    fontSize: FontSize.heading,
    fontWeight: '900',
    color: Colors.light.text,
  },
  historyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  historyLinkText: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  bottomSpacer: {
    height: 20,
  },
  stickyActions: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: Colors.light.card,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  buttonSpacer: {
    height: 10,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: FontSize.heading,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },

  // Modals
  modalKeyboardView: { flex: 1 },
  modalOverlay: { flex: 1, backgroundColor: Colors.light.overlay, justifyContent: 'center', padding: 24 },
  modalCard: { backgroundColor: Colors.light.card, borderRadius: Radius.md, padding: 20, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, flex: 1, marginRight: 8 },
  fieldLabel: {
    fontSize: FontSize.small, fontWeight: '700', color: Colors.light.textMuted, textTransform: 'uppercase',
 marginBottom: 6, marginTop: 8,
  },
  textInput: {
    backgroundColor: Colors.light.surface, borderRadius: Radius.sm, padding: 13, borderWidth: 1.5,
    borderColor: Colors.light.border, fontSize: FontSize.body, color: Colors.light.text, marginBottom: 4,
  },
  row: { flexDirection: 'row', gap: 10 },
  editWarningBox: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, marginBottom: 14,
  },
  editWarningText: { fontSize: FontSize.small, color: Colors.light.textMuted, flex: 1 },

  emptyHistoryText: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center', paddingVertical: 24 },
  historyRow: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.light.lightGray },
  historyRowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  historyField: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.primary, textTransform: 'capitalize' },
  historyDate: { fontSize: FontSize.small, color: Colors.light.textMuted },
  historyChange: { fontSize: FontSize.body, color: Colors.light.textMuted, marginTop: 3 },
  historyNote: { fontSize: FontSize.small, color: Colors.light.warning, marginTop: 3 },
}));
