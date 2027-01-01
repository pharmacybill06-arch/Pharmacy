import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  ScrollView,
  Pressable,
  Platform,
  TextInput,
  Keyboard,
  KeyboardAvoidingView,
  Image,
  Modal,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import CollapsibleSection from '@/components/ui/CollapsibleSection';
import FormInput from '@/components/ui/FormInput';
import SecondaryButton from '@/components/ui/SecondaryButton';
import PrimaryButton from '@/components/ui/PrimaryButton';
import DistributorAutocomplete from '@/components/ui/DistributorAutocomplete';
import GSTLookup from '@/components/ui/GSTLookup';
import UnitPickerField from '@/components/ui/UnitPickerField';
import { PACK_LABELS, BASE_UNITS, capitalize } from '@/constants/units';
import { useAuth } from '@/contexts/AuthContext';
import { checkBillHeader, isExpiryBeforeInvoice, DATE_MESSAGES } from '@/utils/dateRules';
import { isFlaggedPending } from '@/components/bill-form/review';
import LinePricePanel from '@/components/bill-form/LinePricePanel';
import BillTotalCheck from '@/components/bill-form/BillTotalCheck';
import { checkLine, withAmountBasis } from '@/utils/linePrice';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

const REVIEW_COLUMNS = [
  { key: 'name', label: 'ITEM NAME', width: 230 },
  { key: 'batchNumber', label: 'BATCH', width: 118 },
  { key: 'expiryDate', label: 'EXPIRY', width: 104, keyboardType: 'number-pad', placeholder: 'MM/YY' },
  { key: 'quantity', label: 'QTY', width: 64, align: 'right', keyboardType: 'decimal-pad' },
  { key: 'freeQuantity', label: 'FREE', width: 60, align: 'right', keyboardType: 'decimal-pad' },
  // Read-only: charged units + free units, i.e. what physically lands in stock.
  { key: 'totalQuantity', label: 'TOTAL', width: 64, align: 'right', readOnly: true },
  { key: 'status', label: 'CHECK', width: 152, align: 'center' },
];

/** Units that actually enter stock for a line: charged quantity plus free/scheme units. */
const getTotalQuantity = (item) => {
  const qty = Number(item?.quantity) || 0;
  const free = Number(item?.freeQuantity) || 0;
  return Math.round((qty + free) * 1000) / 1000;
};

const REVIEW_TABLE_WIDTH = REVIEW_COLUMNS.reduce((sum, column) => sum + column.width, 0);

/**
 * Item Row Component for column-based human review
 */
const ItemReviewRow = React.forwardRef(({ item, index, onUpdateCell, onVerify, onRemove, invoiceDate, editMode, onUpdatePrice, previousMrp, excludeGst, amountBasis }, ref) => {
  const isVerified = item.humanVerified === true;
  // Only rows the AI doubted get a check, and never while editing a saved bill.
  const showCheck = !editMode && item.needsReview === true;
  const needsReview = !editMode && isFlaggedPending(item);
  const [unitsExpanded, setUnitsExpanded] = useState(false);
  // Prices are checked while reviewing a new bill; a saved bill is edited line by line elsewhere
  const priceCheck = editMode ? null : checkLine({ ...item.linePrice, quantity: item.quantity, freeQuantity: item.freeQuantity, amountBasis });

  // Dual-unit capture (P3) — confirmed value if the row's been touched, else the
  // OCR auto-suggestion. Never silently trusted: the pharmacist opens this panel to
  // see/confirm/edit it, same "one tap in the common case" the rest of the row follows.
  const packLabel = item.packLabel || item.suggestedPackLabel || null;
  const baseUnit = item.baseUnit || item.suggestedBaseUnit || null;
  const packSize = item.packSize || item.suggestedPackSize || null;
  const hasUnitSuggestion = !!(packLabel || baseUnit || packSize);

  return (
    <View ref={ref} collapsable={false}>
    <View
      style={[
        styles.reviewRow,
        (needsReview || priceCheck?.status === 'fail') && styles.reviewRowNeedsCheck,
      ]}
    >
      {REVIEW_COLUMNS.map((column) => {
        const cellSource = column.key === 'totalQuantity' ? getTotalQuantity(item) : item[column.key];
        const rawValue =
          cellSource === undefined || cellSource === null || cellSource === ''
            ? '-'
            : cellSource;

        if (column.key === 'status') {
          return (
            <View key={column.key} style={[styles.reviewCell, { width: column.width }]}>
              <View style={styles.rowActions}>
                {showCheck ? (
                <Pressable
                  style={[
                    styles.verifyButton,
                    isVerified ? styles.verifyButtonDone : styles.verifyButtonPending,
                  ]}
                  onPress={() => onVerify(index)}
                >
                  <MaterialIcons
                    name={isVerified ? 'check-circle' : 'error-outline'}
                    size={16}
                    color={isVerified ? Colors.light.success : Colors.light.warning}
                  />
                  <ThemedText
                    style={[
                      styles.verifyButtonText,
                      isVerified ? styles.verifyTextDone : styles.verifyTextPending,
                    ]}
                   
                  >
                    {isVerified ? 'Done' : 'Check'}
                  </ThemedText>
                </Pressable>
                ) : (
                  <View style={styles.verifyPlaceholder} />
                )}
                <Pressable
                  style={[styles.unitsToggleButton, hasUnitSuggestion && !unitsExpanded && styles.unitsToggleButtonHint]}
                  onPress={() => setUnitsExpanded((v) => !v)}
                >
                  <MaterialIcons name="inventory-2" size={16} color={unitsExpanded ? Colors.light.primary : Colors.light.textMuted} />
                </Pressable>
                <Pressable style={styles.removeIconButton} onPress={() => onRemove(index)}>
                  <MaterialIcons name="delete-outline" size={16} color={Colors.light.danger} />
                </Pressable>
              </View>
            </View>
          );
        }

        const cellText = rawValue === '-'
          ? rawValue
          : column.type === 'money' && Number.isFinite(Number(rawValue))
            ? Number(rawValue).toFixed(2)
            : String(rawValue);

        // Computed columns (TOTAL) are derived from other cells — show, don't edit.
        if (column.readOnly) {
          return (
            <View
              key={column.key}
              style={[
                styles.reviewCell,
                { width: column.width },
                column.align === 'right' && styles.reviewCellRight,
                column.align === 'center' && styles.reviewCellCenter,
              ]}
            >
              <ThemedText
                style={[
                  styles.reviewCellInput,
                  styles.reviewCellComputed,
                  column.align === 'right' && styles.reviewInputRight,
                ]}
               
              >
                {cellText}
              </ThemedText>
            </View>
          );
        }

        return (
          <View
            key={column.key}
            style={[
              styles.reviewCell,
              { width: column.width },
              column.align === 'right' && styles.reviewCellRight,
              column.align === 'center' && styles.reviewCellCenter,
            ]}
          >
            <TextInput
              style={[
                styles.reviewCellInput,
                column.key === 'name' && styles.reviewItemName,
                column.align === 'right' && styles.reviewInputRight,
                column.align === 'center' && styles.reviewInputCenter,
                rawValue === '-' && styles.reviewCellEmpty,
              ]}
              value={rawValue === '-' ? '' : cellText}
              onChangeText={(text) => onUpdateCell(index, column.key, text)}
              onBlur={() => {
                // Validate and normalise expiry date on blur
                if (column.key === 'expiryDate' && rawValue !== '-' && rawValue !== '') {
                  const raw = String(rawValue).trim();
                  // Handle MM/YY or MM-YY
                  const mmyy = raw.match(/^(\d{1,2})[\/\-](\d{2,4})$/);
                  if (mmyy) {
                    let month = parseInt(mmyy[1], 10);
                    let year = parseInt(mmyy[2], 10);
                    // Clamp month to 1-12
                    if (month < 1) month = 1;
                    if (month > 12) month = 12;
                    // Expand 2-digit year
                    if (year < 100) year = 2000 + year;
                    const normalised = `${String(month).padStart(2, '0')}/${String(year).slice(-2)}`;
                    if (normalised !== raw) {
                      onUpdateCell(index, column.key, normalised);
                    }
                  }
                }
              }}
              placeholder={column.placeholder || '-'}
              placeholderTextColor={Colors.light.placeholder}
              keyboardType={column.keyboardType || 'default'}
              selectTextOnFocus
            />
          </View>
        );
      })}
    </View>

    {priceCheck && (
      <LinePricePanel
        item={item}
        check={priceCheck}
        previousMrp={previousMrp}
        excludeGst={excludeGst}
        amountBasis={amountBasis}
        onChange={(field, value) => onUpdatePrice(index, field, value)}
      />
    )}

    {/* Warning only, never a block: a short-dated or wrongly-read expiry */}
    {isExpiryBeforeInvoice(item.expiryDate, invoiceDate) && (
      <View style={styles.expiryWarning}>
        <MaterialIcons name="warning-amber" size={16} color={Colors.light.warning} />
        <ThemedText style={styles.expiryWarningText}>{DATE_MESSAGES.expiryBeforeInvoice}</ThemedText>
      </View>
    )}

    {unitsExpanded && (
      <View style={styles.unitsPanel}>
        <ThemedText style={styles.unitsPanelHint}>
          {hasUnitSuggestion ? 'Item ke naam se bhara hai, ek baar check karein' : 'Nahi mila, zaroorat ho to khud chunein'}
        </ThemedText>
        <View style={styles.unitsPanelRow}>
          <UnitPickerField
            label="Unit 1 (pack)"
            value={packLabel}
            options={PACK_LABELS}
            onChange={(v) => onUpdateCell(index, 'packLabel', v)}
          />
          <UnitPickerField
            label="Unit 2 (base)"
            value={baseUnit}
            options={BASE_UNITS}
            onChange={(v) => onUpdateCell(index, 'baseUnit', v)}
          />
          <View style={{ flex: 0.8 }}>
            <ThemedText style={styles.unitsConversionLabel}>1 {packLabel ? capitalize(packLabel) : 'pack'} =</ThemedText>
            <TextInput
              style={styles.unitsConversionInput}
              value={packSize ? String(packSize) : ''}
              onChangeText={(v) => onUpdateCell(index, 'packSize', v)}
              placeholder="10"
              keyboardType="number-pad"
            />
          </View>
        </View>
      </View>
    )}
    </View>
  );
});
ItemReviewRow.displayName = 'ItemReviewRow';

/**
 * BillFormScreen (Redesigned)
 * IMPORTANT: This wraps the existing BillForm logic with new UI
 * All form logic, state, handlers remain unchanged
 */
export default function BillFormScreen({
  formData,
  onUpdatePharmacyDetails,
  onUpdateInvoiceMetadata,
  onUpdateItems,
  onAddItem,
  onSubmit,
  onSaveDraft,
  onCancel,
  parseLoading = false,
  parseConfidence = null,
  itemsNeedingManualReview = 0,
  imageQualityWarning = null,
  headerUncertainFields = [],
  onUpdateItemCell,
  // Prices of a line: (index, field, text); previousMrps: same order as formData.items
  onUpdateItemPrice,
  previousMrps = [],
  onRemoveItem,
  onVerifyItem,
  // Distributor-related props
  selectedDistributor = null,
  distributorSearchQuery = '',
  onDistributorSearchChange,
  onDistributorSelect,
  onAddNewDistributor,
  // GST Lookup props
  onGstLookupDistributorFound,
  onGstLookupError,
  distributorMode = 'search', // 'search' | 'gst'
  onDistributorModeChange,
  // The bill photo stays on screen while the user fills the mandatory fields
  billImageUri = null,
  // Field errors from the server (e.g. INVALID_BILL_DETAILS), keyed by field
  serverFieldErrors = {},
  // Editing a saved bill: no row checks
  editMode = false,
  // { index, nonce }: scroll to this row (from the "Dikhao" button)
  focusItem = null,
}) {
  // Get user ID for product suggestions
  const { user } = useAuth();
  const userId = user?.id;
  const [photoOpen, setPhotoOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const scrollRef = useRef(null);
  const rowRefs = useRef({});
  const scrollY = useRef(0);
  const [itemsSectionKey, setItemsSectionKey] = useState(0);

  // While typing, only Save stays above the keyboard, and the field comes up to where it can
  // be seen along with the check under it: together the buttons and keyboard used to cover both.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    let timer;
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      setKeyboardOpen(true);
      timer = setTimeout(() => {
        const input = TextInput.State.currentlyFocusedInput();
        const scroll = scrollRef.current;
        if (!input || !scroll?.measureInWindow) return;
        scroll.measureInWindow((_x, top, _w, visible) => {
          input.measureInWindow((_ix, y, _iw, height) => {
            if (y >= top && y + height + 80 <= top + visible) return;
            scroll.scrollTo({ y: Math.max(0, scrollY.current + y - top - 40), animated: true });
          });
        });
      }, 200); // after the list has shrunk
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      clearTimeout(timer);
      shown.remove();
      hidden.remove();
    };
  }, []);

  const itemCount = formData.items?.length || 0;
  const amountBasis = withAmountBasis(
    (formData.items || []).map((item) => ({ ...item.linePrice, quantity: item.quantity }))
  )[0]?.amountBasis;
  const flaggedCount = editMode ? 0 : (formData.items || []).filter((item) => item.needsReview === true).length;
  const pendingReviewCount = editMode ? 0 : (formData.items || []).filter(isFlaggedPending).length;

  // Invoice number + date are mandatory; a future invoice date or a due date before
  // the invoice date is impossible. The button stays tappable and says what is wrong.
  const headerCheck = checkBillHeader(formData);
  const headerErrors = { ...serverFieldErrors, ...headerCheck.errors };
  const headerOk = Object.keys(headerCheck.errors).length === 0;
  const submitTitle = !headerOk ? 'Fix Invoice No. and Date' : 'Save Bill';

  // "Dikhao": open the Items section (re-mount it expanded) and scroll to the row.
  useEffect(() => {
    if (!focusItem) return undefined;
    setItemsSectionKey((k) => k + 1);
    const timer = setTimeout(() => {
      const row = rowRefs.current[focusItem.index];
      const scroll = scrollRef.current;
      const inner = scroll?.getInnerViewRef?.() || scroll?.getInnerViewNode?.();
      if (!row || !scroll || !inner) return;
      row.measureLayout(
        inner,
        (_x, y) => scroll.scrollTo({ y: Math.max(0, y - 120), animated: true }),
        () => {}
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [focusItem]);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <AppBar title="Edit Bill" onBack={onCancel} />

        <KeyboardAvoidingView
          style={styles.keyboardView}
          behavior={Platform.OS === 'ios' ? 'padding' : keyboardOpen ? 'height' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
        >
        <ScrollView
          ref={scrollRef}
          onScroll={(e) => { scrollY.current = e.nativeEvent.contentOffset.y; }}
          scrollEventThrottle={16}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 160 + insets.bottom }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Status Pills */}
          {parseLoading && (
            <View style={styles.statusPill}>
              <MaterialIcons name="sync" size={16} color={Colors.light.primary} />
              <ThemedText style={styles.statusText}>
                Bill padha ja raha hai...
              </ThemedText>
            </View>
          )}

          {parseConfidence !== null && !parseLoading && (
            <View style={styles.statusPill}>
              <MaterialIcons name="auto-awesome" size={16} color={Colors.light.primary} />
              <ThemedText style={styles.statusText}>
                Expiry Parse • {(parseConfidence * 100).toFixed(1)}% confidence
                {itemsNeedingManualReview > 0 &&
                  ` • ${itemsNeedingManualReview} items need review`}
              </ThemedText>
            </View>
          )}

          {/* Blur warning banner */}
          {imageQualityWarning && !parseLoading && (
            <View style={styles.warnBanner}>
              <MaterialIcons name="warning-amber" size={16} color={Colors.light.warning} />
              <ThemedText style={styles.warnBannerText}>{imageQualityWarning}</ThemedText>
            </View>
          )}

          {/* Uncertain header fields banner */}
          {headerUncertainFields.length > 0 && !parseLoading && (
            <View style={styles.warnBanner}>
              <MaterialIcons name="error-outline" size={16} color={Colors.light.warning} />
              <ThemedText style={styles.warnBannerText}>
                Ye fields check karein: {headerUncertainFields.join(', ')}
              </ThemedText>
            </View>
          )}

          {/* Distributor Details Section */}
          <CollapsibleSection
            title="Distributor Details"
            icon="business"
            defaultExpanded={true}
          >
            <View style={styles.distributorSection}>
              {/* Mode Toggle Tabs */}
              <View style={styles.modeToggle}>
                <Pressable
                  style={[
                    styles.modeTab,
                    distributorMode === 'search' && styles.modeTabActive,
                  ]}
                  onPress={() => onDistributorModeChange?.('search')}
                >
                  <MaterialIcons
                    name="search"
                    size={16}
                    color={distributorMode === 'search' ? Colors.light.primary : Colors.light.textMuted}
                  />
                  <ThemedText
                    style={[
                      styles.modeTabText,
                      distributorMode === 'search' && styles.modeTabTextActive,
                    ]}
                  >
                    Search by Name
                  </ThemedText>
                </Pressable>
                <Pressable
                  style={[
                    styles.modeTab,
                    distributorMode === 'gst' && styles.modeTabActive,
                  ]}
                  onPress={() => onDistributorModeChange?.('gst')}
                >
                  <MaterialIcons
                    name="description"
                    size={16}
                    color={distributorMode === 'gst' ? Colors.light.primary : Colors.light.textMuted}
                  />
                  <ThemedText
                    style={[
                      styles.modeTabText,
                      distributorMode === 'gst' && styles.modeTabTextActive,
                    ]}
                  >
                    Lookup by GST
                  </ThemedText>
                </Pressable>
              </View>

              {/* Mode: Search by Name (existing) */}
              {distributorMode === 'search' && (
                <>
                  <ThemedText style={styles.fieldLabel}>Distributor Name *</ThemedText>
                  <DistributorAutocomplete
                    userId={userId}
                    value={distributorSearchQuery || formData.pharmacyName}
                    onChangeText={onDistributorSearchChange}
                    onDistributorSelect={onDistributorSelect}
                    onAddNew={onAddNewDistributor}
                    placeholder="Search or add distributor"
                    selectedDistributor={selectedDistributor}
                  />
                </>
              )}

              {/* Mode: GST Lookup */}
              {distributorMode === 'gst' && (
                <>
                  <ThemedText style={styles.fieldLabel}>Enter GST Number</ThemedText>
                  <GSTLookup
                    onDistributorFound={onGstLookupDistributorFound}
                    onError={onGstLookupError}
                    initialGstin={formData.gstin || ''}
                  />
                </>
              )}
              
              {/* Show additional details when distributor is selected */}
              {selectedDistributor && (
                <View style={styles.distributorInfo}>
                  <View style={styles.distributorInfoHeader}>
                    <MaterialIcons name="check-circle" size={16} color={Colors.light.success} />
                    <ThemedText style={styles.distributorSelectedText}>
                      Distributor Selected
                    </ThemedText>
                    <Pressable
                      onPress={() => onDistributorSelect?.(null)}
                      style={styles.clearDistributorButton}
                    >
                      <MaterialIcons name="cancel" size={16} color={Colors.light.iconMuted} />
                    </Pressable>
                  </View>

                  <View style={styles.distributorInfoBody}>
                    <View style={styles.infoRow}>
                      <MaterialIcons name="business" size={16} color={Colors.light.textMuted} />
                      <ThemedText style={styles.infoText}>{selectedDistributor.name}</ThemedText>
                    </View>
                    {selectedDistributor.gstin && (
                      <View style={styles.infoRow}>
                        <MaterialIcons name="description" size={16} color={Colors.light.textMuted} />
                        <ThemedText style={styles.infoText}>GSTIN: {selectedDistributor.gstin}</ThemedText>
                      </View>
                    )}
                    {selectedDistributor.phone && (
                      <View style={styles.infoRow}>
                        <MaterialIcons name="call" size={16} color={Colors.light.textMuted} />
                        <ThemedText style={styles.infoText}>{selectedDistributor.phone}</ThemedText>
                      </View>
                    )}
                    {selectedDistributor.address && (
                      <View style={styles.infoRow}>
                        <MaterialIcons name="location-on" size={16} color={Colors.light.textMuted} />
                        <ThemedText style={styles.infoText}>{selectedDistributor.address}</ThemedText>
                      </View>
                    )}
                    {selectedDistributor.dlNumber && (
                      <View style={styles.infoRow}>
                        <MaterialIcons name="credit-card" size={16} color={Colors.light.textMuted} />
                        <ThemedText style={styles.infoText}>DL: {selectedDistributor.dlNumber}</ThemedText>
                      </View>
                    )}
                  </View>
                </View>
              )}
              
              {/* Show manual entry hint when searching with no selection */}
              {!selectedDistributor && distributorMode === 'search' && distributorSearchQuery && distributorSearchQuery.length > 0 && (
                <View style={styles.manualEntryHint}>
                  <MaterialIcons name="info-outline" size={16} color={Colors.light.primary} />
                  <ThemedText style={styles.hintText}>
                    Kam se kam 2 akshar likhein, ya naya distributor jodein
                  </ThemedText>
                </View>
              )}
            </View>
          </CollapsibleSection>

          {/* Invoice Metadata Section */}
          <CollapsibleSection
            title="Invoice Details"
            icon="receipt-long"
            defaultExpanded={true}
          >
            {billImageUri ? (
              <Pressable onPress={() => setPhotoOpen(true)} style={styles.billPhotoWrap}>
                <Image source={{ uri: billImageUri }} style={styles.billPhoto} resizeMode="contain" />
                <View style={styles.billPhotoHint}>
                  <MaterialIcons name="open-in-full" size={16} color={Colors.light.white} />
                  <ThemedText style={styles.billPhotoHintText}>Bill photo (tap to zoom)</ThemedText>
                </View>
              </Pressable>
            ) : null}
            <View style={styles.row}>
              <View style={styles.halfWidth}>
                <FormInput
                  label="Invoice Number"
                  value={formData.invoiceNumber}
                  onChangeText={(text) =>
                    onUpdateInvoiceMetadata({ invoiceNumber: text })
                  }
                  placeholder="INV-001"
                  uncertain={headerUncertainFields.includes('invoiceNumber')}
                  required
                  error={headerErrors.invoiceNumber}
                />
              </View>
              <View style={styles.halfWidth}>
                <FormInput
                  label="Invoice Date"
                  value={formData.invoiceDate}
                  onChangeText={(text) =>
                    onUpdateInvoiceMetadata({ invoiceDate: text })
                  }
                  placeholder="DD-MM-YYYY"
                  uncertain={headerUncertainFields.includes('invoiceDate')}
                  required
                  error={headerErrors.invoiceDate}
                />
              </View>
            </View>
            <View style={styles.row}>
              <View style={styles.halfWidth}>
                <FormInput
                  label="Due Date"
                  value={formData.dueDate}
                  onChangeText={(text) =>
                    onUpdateInvoiceMetadata({ dueDate: text })
                  }
                  placeholder="DD-MM-YYYY"
                  error={headerErrors.dueDate}
                />
              </View>
              <View style={styles.halfWidth}>
                <FormInput
                  label="Payment Type"
                  value={formData.paymentType}
                  onChangeText={(text) =>
                    onUpdateInvoiceMetadata({ paymentType: text })
                  }
                  placeholder="Cash/Credit"
                />
              </View>
            </View>
            <View style={styles.row}>
              <View style={styles.halfWidth}>
                <FormInput
                  label="Total Payment (₹)"
                  value={formData.grandTotal}
                  onChangeText={(text) =>
                    onUpdateInvoiceMetadata({ grandTotal: text })
                  }
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                />
              </View>
            </View>
            {!editMode && <BillTotalCheck items={formData.items} total={formData.grandTotal} />}
          </CollapsibleSection>

          {/* Items Section */}
          <CollapsibleSection
            key={`items-${itemsSectionKey}`}
            title="Items"
            icon="format-list-bulleted"
            defaultExpanded={true}
          >
            {flaggedCount > 0 && (
            <View style={styles.reviewSummary}>
              <View style={styles.reviewSummaryItem}>
                <ThemedText style={styles.reviewSummaryValue}>{itemCount}</ThemedText>
                <ThemedText style={styles.reviewSummaryLabel}>Rows</ThemedText>
              </View>
              <View style={styles.reviewSummaryDivider} />
              <View style={styles.reviewSummaryItem}>
                <ThemedText
                  style={[
                    styles.reviewSummaryValue,
                    pendingReviewCount > 0 ? styles.pendingValue : styles.verifiedValue,
                  ]}
                >
                  {pendingReviewCount}
                </ThemedText>
                <ThemedText style={styles.reviewSummaryLabel}>To check</ThemedText>
              </View>
            </View>
            )}

            <View style={styles.itemsContainer}>
              {formData.items && formData.items.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={true}>
                  <View style={[styles.reviewTable, { width: REVIEW_TABLE_WIDTH }]}>
                    <View style={styles.reviewHeader}>
                      {REVIEW_COLUMNS.map((column) => (
                        <View
                          key={column.key}
                          style={[
                            styles.reviewHeaderCell,
                            { width: column.width },
                            column.align === 'right' && styles.reviewCellRight,
                            column.align === 'center' && styles.reviewCellCenter,
                          ]}
                        >
                          <ThemedText style={styles.reviewHeaderText}>
                            {column.label}
                          </ThemedText>
                        </View>
                      ))}
                    </View>

                    {formData.items.map((item, index) => (
                      <ItemReviewRow
                        key={item.id || index}
                        ref={(node) => { rowRefs.current[index] = node; }}
                        editMode={editMode}
                        item={item}
                        index={index}
                        onUpdateCell={onUpdateItemCell}
                        onUpdatePrice={onUpdateItemPrice}
                        previousMrp={previousMrps[index]}
                        excludeGst={user?.netRateExcludesGst === true}
                        amountBasis={amountBasis}
                        onVerify={onVerifyItem}
                        onRemove={onRemoveItem}
                        invoiceDate={formData.invoiceDate}
                      />
                    ))}
                  </View>
                </ScrollView>
              ) : (
                <ThemedText style={styles.emptyText}>
                  Abhi koi item nahi hai
                </ThemedText>
              )}
            </View>
            
            <SecondaryButton
              title="Add Item"
              icon="add"
              borderColor={Colors.light.primary}
              textColor={Colors.light.primary}
              onPress={onAddItem}
            />
          </CollapsibleSection>

          {/* Bottom Spacer for Sticky Actions */}
          <View style={styles.bottomSpacer} />
        </ScrollView>

        {/* Sticky Bottom Actions */}
        <View style={[styles.stickyActions, { paddingBottom: 16 + (keyboardOpen ? 0 : insets.bottom) }]}>
          <PrimaryButton
            title={submitTitle}
            icon={headerOk ? 'check-circle-outline' : 'error-outline'}
            onPress={onSubmit}
          />
          
          {onSaveDraft && !keyboardOpen && (
            <>
              <View style={styles.buttonSpacer} />
              <SecondaryButton
                title="Save as Draft"
                icon="description"
                onPress={onSaveDraft}
              />
            </>
          )}
          
          {onCancel && !keyboardOpen && (
            <>
              <View style={styles.buttonSpacer} />
              <SecondaryButton title="Cancel" onPress={onCancel} />
            </>
          )}
        </View>
        </KeyboardAvoidingView>

        <Modal visible={photoOpen} transparent animationType="fade" onRequestClose={() => setPhotoOpen(false)}>
          <Pressable style={styles.photoModal} onPress={() => setPhotoOpen(false)}>
            {billImageUri ? (
              <Image source={{ uri: billImageUri }} style={styles.photoModalImage} resizeMode="contain" />
            ) : null}
          </Pressable>
        </Modal>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = themedStyles(() => ({
  billPhotoWrap: {
    height: 180,
    borderRadius: Radius.md,
    overflow: 'hidden',
    backgroundColor: Colors.light.text,
    marginBottom: 14,
  },
  billPhoto: { width: '100%', height: '100%' },
  billPhotoHint: {
    position: 'absolute', right: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: Colors.light.overlay, borderRadius: Radius.md, paddingHorizontal: 8, paddingVertical: 4,
  },
  billPhotoHintText: { color: Colors.light.white, fontSize: FontSize.small, fontWeight: '600' },
  photoModal: { flex: 1, backgroundColor: Colors.light.overlay, justifyContent: 'center' },
  photoModalImage: { width: '100%', height: '90%' },
  expiryWarning: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: Colors.light.warningLight, paddingHorizontal: 10, paddingVertical: 5,
  },
  expiryWarningText: { fontSize: FontSize.small, color: Colors.light.warning, fontWeight: '600' },
  container: {
    flex: 1,
    backgroundColor: Colors.light.surface,
  },
  safeArea: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 160,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.primaryLight,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 16,
  },
  statusText: {
    fontSize: FontSize.small,
    fontWeight: '700',
    color: Colors.light.primary,
    marginLeft: 6,
    flex: 1,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Colors.light.warningLight,
    borderWidth: 1,
    borderColor: Colors.light.warningBorder,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 8,
  },
  warnBannerText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.warning,
    flex: 1,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  halfWidth: {
    flex: 1,
  },
  itemsContainer: {
    marginBottom: 12,
  },
  reviewSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  reviewSummaryItem: {
    minWidth: 78,
  },
  reviewSummaryValue: {
    fontSize: FontSize.title,
    fontWeight: '900',
    color: Colors.light.text,
  },
  reviewSummaryLabel: {
    fontSize: FontSize.small,
    fontWeight: '700',
    color: Colors.light.textMuted,
    textTransform: 'uppercase',
  },
  reviewSummaryDivider: {
    width: 1,
    height: 34,
    backgroundColor: Colors.light.border,
    marginHorizontal: 12,
  },
  pendingValue: {
    color: Colors.light.warning,
  },
  verifiedValue: {
    color: Colors.light.success,
  },
  reviewTable: {
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: Radius.sm,
    overflow: 'hidden',
    backgroundColor: Colors.light.card,
  },
  reviewHeader: {
    flexDirection: 'row',
    backgroundColor: Colors.light.border,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderStrong,
  },
  reviewHeaderCell: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRightWidth: 1,
    borderRightColor: Colors.light.borderStrong,
  },
  reviewHeaderText: {
    fontSize: FontSize.small,
    fontWeight: '900',
    color: Colors.light.textMuted,
  },
  reviewRow: {
    flexDirection: 'row',
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    backgroundColor: Colors.light.card,
  },
  // AI ko shak: clearly yellow so the 2 doubtful rows stand out of 20
  reviewRowNeedsCheck: {
    backgroundColor: Colors.light.warningLight,
  },
  // Keeps the units/delete icons aligned on rows without a check
  verifyPlaceholder: {
    width: 72,
  },
  reviewRowPressed: {
    backgroundColor: Colors.light.primaryLight,
  },
  reviewCell: {
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRightWidth: 1,
    borderRightColor: Colors.light.border,
  },
  reviewCellRight: {
    alignItems: 'flex-end',
  },
  reviewCellCenter: {
    alignItems: 'center',
  },
  reviewCellText: {
    fontSize: FontSize.small,
    fontWeight: '700',
    color: Colors.light.text,
  },
  reviewItemName: {
    fontSize: FontSize.small,
    fontWeight: '800',
  },
  reviewCellEmpty: {
    color: Colors.light.textMuted,
  },
  // Derived TOTAL cell — visually distinct from the editable ones so it reads as an
  // answer rather than an empty field the pharmacist is expected to fill.
  reviewCellComputed: {
    color: Colors.light.primary,
    fontWeight: '800',
    backgroundColor: Colors.light.primaryLight,
    borderColor: 'transparent',
  },
  verifyButton: {
    minHeight: 30,
    minWidth: 72,
    borderRadius: Radius.sm,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
  },
  verifyButtonPending: {
    backgroundColor: Colors.light.warningLight,
    borderColor: Colors.light.warningBorder,
  },
  verifyButtonDone: {
    backgroundColor: Colors.light.successLight,
    borderColor: Colors.light.successBorder,
  },
  verifyButtonText: {
    fontSize: FontSize.small,
    fontWeight: '900',
  },
  verifyTextPending: {
    color: Colors.light.warning,
  },
  verifyTextDone: {
    color: Colors.light.success,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  removeIconButton: {
    width: 28,
    height: 28,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.dangerLight,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.dangerBorder,
    flexShrink: 0,
  },
  unitsToggleButton: {
    width: 28,
    height: 28,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
    flexShrink: 0,
  },
  unitsToggleButtonHint: {
    backgroundColor: Colors.light.primaryLight,
    borderColor: Colors.light.primaryBorder,
  },
  unitsPanel: {
    width: '100%',
    backgroundColor: Colors.light.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  unitsPanelHint: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
    marginBottom: 8,
  },
  unitsPanelRow: {
    flexDirection: 'row',
    gap: 8,
  },
  unitsConversionLabel: {
    fontSize: FontSize.small,
    fontWeight: '700',
    color: Colors.light.textMuted,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  unitsConversionInput: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.sm,
    padding: 13,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.text,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.md,
    padding: 12,
    marginBottom: 12,
  },
  itemRowPressed: {
    opacity: 0.7,
    backgroundColor: Colors.light.surface,
  },
  itemRowLeft: {
    flex: 1,
    marginRight: 12,
  },
  itemName: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.text,
    marginBottom: 4,
  },
  itemMeta: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  itemRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  itemTotal: {
    fontSize: FontSize.body,
    fontWeight: '800',
    color: Colors.light.text,
  },
  emptyText: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.textMuted,
    textAlign: 'center',
    paddingVertical: 20,
  },
  totalsCard: {
    padding: 14,
    backgroundColor: Colors.light.surface,
  },
  totalsContainer: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    padding: 14,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  editableRow: {
    marginBottom: 8,
  },
  autoValue: {
    fontStyle: 'italic',
    color: Colors.light.textMuted,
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
  calculatedAmountText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.success,
    marginTop: 4,
    marginLeft: 2,
  },
  dualInputRow: {
    flexDirection: 'row',
    gap: 10,
  },
  dualInputHalf: {
    flex: 1,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.light.border,
    marginVertical: 8,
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
  bottomSpacer: {
    height: 20,
  },
  editorContainer: {
    backgroundColor: Colors.light.primaryLight,
    borderWidth: 2,
    borderColor: Colors.light.primary,
    borderRadius: Radius.md,
    padding: 12,
    marginBottom: 10,
  },
  doneButton: {
    marginTop: 10,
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
  // Distributor section styles
  distributorSection: {
    position: 'relative',
    zIndex: 100,
  },
  modeToggle: {
    flexDirection: 'row',
    backgroundColor: Colors.light.lightGray,
    borderRadius: Radius.sm,
    padding: 3,
    marginBottom: 14,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: Radius.sm,
    gap: 5,
  },
  modeTabActive: {
    backgroundColor: Colors.light.card,
  },
  modeTabText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  modeTabTextActive: {
    color: Colors.light.primary,
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.textMuted,
    marginBottom: 8,
  },
  distributorInfo: {
    marginTop: 12,
    backgroundColor: Colors.light.successLight,
    borderWidth: 1,
    borderColor: Colors.light.successBorder,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  distributorInfoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.light.successLight,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  distributorSelectedText: {
    fontSize: FontSize.small,
    fontWeight: '700',
    color: Colors.light.success,
    flex: 1,
  },
  clearDistributorButton: {
    padding: 2,
  },
  distributorInfoBody: {
    padding: 12,
    gap: 8,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoText: {
    fontSize: FontSize.body,
    fontWeight: '500',
    color: Colors.light.textMuted,
    flex: 1,
  },
  manualEntryHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingHorizontal: 4,
  },
  hintText: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.primary,
    flex: 1,
  },
}));
