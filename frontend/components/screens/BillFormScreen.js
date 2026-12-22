import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
  TextInput,
  KeyboardAvoidingView,
  Image,
  Modal,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { Ionicons } from '@expo/vector-icons';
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
import { Colors } from '@/constants/theme';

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
const ItemReviewRow = React.forwardRef(({ item, index, onUpdateCell, onVerify, onRemove, invoiceDate, editMode }, ref) => {
  const isVerified = item.humanVerified === true;
  // Only rows the AI doubted get a check, and never while editing a saved bill.
  const showCheck = !editMode && item.needsReview === true;
  const needsReview = !editMode && isFlaggedPending(item);
  const [unitsExpanded, setUnitsExpanded] = useState(false);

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
        needsReview && styles.reviewRowNeedsCheck,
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
                  <Ionicons
                    name={isVerified ? 'checkmark-circle' : 'alert-circle-outline'}
                    size={14}
                    color={isVerified ? '#047857' : '#B45309'}
                  />
                  <ThemedText
                    style={[
                      styles.verifyButtonText,
                      isVerified ? styles.verifyTextDone : styles.verifyTextPending,
                    ]}
                    numberOfLines={1}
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
                  <Ionicons name="cube-outline" size={14} color={unitsExpanded ? Colors.light.primary : '#64748B'} />
                </Pressable>
                <Pressable style={styles.removeIconButton} onPress={() => onRemove(index)}>
                  <Ionicons name="trash-outline" size={15} color="#DC2626" />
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
                numberOfLines={1}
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

    {/* Warning only, never a block: a short-dated or wrongly-read expiry */}
    {isExpiryBeforeInvoice(item.expiryDate, invoiceDate) && (
      <View style={styles.expiryWarning}>
        <Ionicons name="warning-outline" size={13} color="#B45309" />
        <ThemedText style={styles.expiryWarningText}>{DATE_MESSAGES.expiryBeforeInvoice}</ThemedText>
      </View>
    )}

    {unitsExpanded && (
      <View style={styles.unitsPanel}>
        <ThemedText style={styles.unitsPanelHint}>
          {hasUnitSuggestion ? 'Auto-suggested from the item name — confirm or edit' : 'Not detected — pick manually if needed'}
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
  const [itemsSectionKey, setItemsSectionKey] = useState(0);

  const itemCount = formData.items?.length || 0;
  const flaggedCount = editMode ? 0 : (formData.items || []).filter((item) => item.needsReview === true).length;
  const pendingReviewCount = editMode ? 0 : (formData.items || []).filter(isFlaggedPending).length;

  // Invoice number + date are mandatory; a future invoice date or a due date before
  // the invoice date is impossible. The button stays tappable and says what is wrong.
  const headerCheck = checkBillHeader(formData);
  const headerErrors = { ...serverFieldErrors, ...headerCheck.errors };
  const headerOk = Object.keys(headerCheck.errors).length === 0;
  const submitTitle = !headerOk ? 'Invoice number aur date sahi bharein' : 'Save Expiry Items';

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
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
        >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 160 + insets.bottom }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Status Pills */}
          {parseLoading && (
            <View style={styles.statusPill}>
              <Ionicons name="sync-outline" size={16} color={Colors.light.primary} />
              <ThemedText style={styles.statusText}>
                AI is reading expiry dates from your bill...
              </ThemedText>
            </View>
          )}

          {parseConfidence !== null && !parseLoading && (
            <View style={styles.statusPill}>
              <Ionicons name="sparkles-outline" size={16} color={Colors.light.primary} />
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
              <Ionicons name="warning-outline" size={16} color="#92400E" />
              <ThemedText style={styles.warnBannerText}>{imageQualityWarning}</ThemedText>
            </View>
          )}

          {/* Uncertain header fields banner */}
          {headerUncertainFields.length > 0 && !parseLoading && (
            <View style={styles.warnBanner}>
              <Ionicons name="alert-circle-outline" size={16} color="#92400E" />
              <ThemedText style={styles.warnBannerText}>
                Fields need verification: {headerUncertainFields.join(', ')}
              </ThemedText>
            </View>
          )}

          {/* Distributor Details Section */}
          <CollapsibleSection
            title="Distributor Details"
            icon="business-outline"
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
                  <Ionicons
                    name="search-outline"
                    size={15}
                    color={distributorMode === 'search' ? Colors.light.primary : '#64748B'}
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
                  <Ionicons
                    name="document-text-outline"
                    size={15}
                    color={distributorMode === 'gst' ? Colors.light.primary : '#64748B'}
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
                    <Ionicons name="checkmark-circle" size={16} color="#059669" />
                    <ThemedText style={styles.distributorSelectedText}>
                      Distributor Selected
                    </ThemedText>
                    <Pressable
                      onPress={() => onDistributorSelect?.(null)}
                      style={styles.clearDistributorButton}
                    >
                      <Ionicons name="close-circle" size={16} color={Colors.light.iconMuted} />
                    </Pressable>
                  </View>

                  <View style={styles.distributorInfoBody}>
                    <View style={styles.infoRow}>
                      <Ionicons name="business-outline" size={16} color="#64748B" />
                      <ThemedText style={styles.infoText}>{selectedDistributor.name}</ThemedText>
                    </View>
                    {selectedDistributor.gstin && (
                      <View style={styles.infoRow}>
                        <Ionicons name="document-text-outline" size={16} color="#64748B" />
                        <ThemedText style={styles.infoText}>GSTIN: {selectedDistributor.gstin}</ThemedText>
                      </View>
                    )}
                    {selectedDistributor.phone && (
                      <View style={styles.infoRow}>
                        <Ionicons name="call-outline" size={16} color="#64748B" />
                        <ThemedText style={styles.infoText}>{selectedDistributor.phone}</ThemedText>
                      </View>
                    )}
                    {selectedDistributor.address && (
                      <View style={styles.infoRow}>
                        <Ionicons name="location-outline" size={16} color="#64748B" />
                        <ThemedText style={styles.infoText}>{selectedDistributor.address}</ThemedText>
                      </View>
                    )}
                    {selectedDistributor.dlNumber && (
                      <View style={styles.infoRow}>
                        <Ionicons name="card-outline" size={16} color="#64748B" />
                        <ThemedText style={styles.infoText}>DL: {selectedDistributor.dlNumber}</ThemedText>
                      </View>
                    )}
                  </View>
                </View>
              )}
              
              {/* Show manual entry hint when searching with no selection */}
              {!selectedDistributor && distributorMode === 'search' && distributorSearchQuery && distributorSearchQuery.length > 0 && (
                <View style={styles.manualEntryHint}>
                  <Ionicons name="information-circle-outline" size={16} color={Colors.light.primary} />
                  <ThemedText style={styles.hintText}>
                    Type at least 2 characters to search, or add as new distributor
                  </ThemedText>
                </View>
              )}
            </View>
          </CollapsibleSection>

          {/* Invoice Metadata Section */}
          <CollapsibleSection
            title="Invoice Metadata"
            icon="receipt-outline"
            defaultExpanded={true}
          >
            {billImageUri ? (
              <Pressable onPress={() => setPhotoOpen(true)} style={styles.billPhotoWrap}>
                <Image source={{ uri: billImageUri }} style={styles.billPhoto} resizeMode="contain" />
                <View style={styles.billPhotoHint}>
                  <Ionicons name="expand-outline" size={12} color="#FFFFFF" />
                  <ThemedText style={styles.billPhotoHintText}>Bill photo — tap to zoom</ThemedText>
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
          </CollapsibleSection>

          {/* Items Section */}
          <CollapsibleSection
            key={`items-${itemsSectionKey}`}
            title="Items"
            icon="list-outline"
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
                <ThemedText style={styles.reviewSummaryLabel}>AI ko shak</ThemedText>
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
                          <ThemedText style={styles.reviewHeaderText} numberOfLines={1}>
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
                        onVerify={onVerifyItem}
                        onRemove={onRemoveItem}
                        invoiceDate={formData.invoiceDate}
                      />
                    ))}
                  </View>
                </ScrollView>
              ) : (
                <ThemedText style={styles.emptyText}>
                  No items added yet
                </ThemedText>
              )}
            </View>
            
            <SecondaryButton
              title="Add Item"
              icon="add-outline"
              borderColor={Colors.light.primary}
              textColor={Colors.light.primary}
              onPress={onAddItem}
            />
          </CollapsibleSection>

          {/* Bottom Spacer for Sticky Actions */}
          <View style={styles.bottomSpacer} />
        </ScrollView>

        {/* Sticky Bottom Actions */}
        <View style={[styles.stickyActions, { paddingBottom: 16 + insets.bottom }]}>
          <PrimaryButton
            title={submitTitle}
            icon={headerOk ? 'checkmark-circle-outline' : 'alert-circle-outline'}
            onPress={onSubmit}
          />
          
          {onSaveDraft && (
            <>
              <View style={styles.buttonSpacer} />
              <SecondaryButton
                title="Save as Draft"
                icon="document-text-outline"
                onPress={onSaveDraft}
              />
            </>
          )}
          
          {onCancel && (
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

const styles = StyleSheet.create({
  billPhotoWrap: {
    height: 180,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    marginBottom: 14,
  },
  billPhoto: { width: '100%', height: '100%' },
  billPhotoHint: {
    position: 'absolute', right: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: 'rgba(15,23,42,0.7)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4,
  },
  billPhotoHintText: { color: '#FFFFFF', fontSize: 11, fontWeight: '600' },
  photoModal: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' },
  photoModalImage: { width: '100%', height: '90%' },
  expiryWarning: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: '#FFFBEB', paddingHorizontal: 10, paddingVertical: 5,
  },
  expiryWarningText: { fontSize: 11, color: '#92400E', fontWeight: '600' },
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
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
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 16,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.primary,
    marginLeft: 6,
    flex: 1,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 8,
  },
  warnBannerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
    flex: 1,
    lineHeight: 18,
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
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  reviewSummaryItem: {
    minWidth: 78,
  },
  reviewSummaryValue: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0F172A',
  },
  reviewSummaryLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
  },
  reviewSummaryDivider: {
    width: 1,
    height: 34,
    backgroundColor: '#E2E8F0',
    marginHorizontal: 12,
  },
  pendingValue: {
    color: '#B45309',
  },
  verifiedValue: {
    color: '#047857',
  },
  reviewTable: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  reviewHeader: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderBottomWidth: 1,
    borderBottomColor: '#CBD5E1',
  },
  reviewHeaderCell: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  reviewHeaderText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#334155',
    letterSpacing: 0,
  },
  reviewRow: {
    flexDirection: 'row',
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  // AI ko shak: clearly yellow so the 2 doubtful rows stand out of 20
  reviewRowNeedsCheck: {
    backgroundColor: '#FEF08A',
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
    borderRightColor: '#E2E8F0',
  },
  reviewCellRight: {
    alignItems: 'flex-end',
  },
  reviewCellCenter: {
    alignItems: 'center',
  },
  reviewCellText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
    lineHeight: 16,
  },
  reviewItemName: {
    fontSize: 12,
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
    borderRadius: 999,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
  },
  verifyButtonPending: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
  },
  verifyButtonDone: {
    backgroundColor: '#D1FAE5',
    borderColor: '#86EFAC',
  },
  verifyButtonText: {
    fontSize: 11,
    fontWeight: '900',
  },
  verifyTextPending: {
    color: '#B45309',
  },
  verifyTextDone: {
    color: '#047857',
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  removeIconButton: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#FECACA',
    flexShrink: 0,
  },
  unitsToggleButton: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexShrink: 0,
  },
  unitsToggleButtonHint: {
    backgroundColor: Colors.light.primaryLight,
    borderColor: Colors.light.primaryBorder,
  },
  unitsPanel: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  unitsPanelHint: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 8,
  },
  unitsPanelRow: {
    flexDirection: 'row',
    gap: 8,
  },
  unitsConversionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  unitsConversionInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 13,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
  },
  itemRowPressed: {
    opacity: 0.7,
    backgroundColor: '#F8FAFC',
  },
  itemRowLeft: {
    flex: 1,
    marginRight: 12,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 4,
  },
  itemMeta: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  itemRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  itemTotal: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  emptyText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.textMuted,
    textAlign: 'center',
    paddingVertical: 20,
  },
  totalsCard: {
    padding: 14,
    backgroundColor: '#F8FAFC',
  },
  totalsContainer: {
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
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
    color: '#475569',
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#64748B',
  },
  totalValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  calculatedAmountText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#059669',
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
    backgroundColor: '#E2E8F0',
    marginVertical: 8,
  },
  grandTotalLabel: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  grandTotalValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0F172A',
  },
  bottomSpacer: {
    height: 20,
  },
  editorContainer: {
    backgroundColor: Colors.light.primaryLight,
    borderWidth: 2,
    borderColor: Colors.light.primary,
    borderRadius: 16,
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
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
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
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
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
    borderRadius: 8,
    gap: 5,
  },
  modeTabActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  modeTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  modeTabTextActive: {
    color: Colors.light.primary,
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 8,
  },
  distributorInfo: {
    marginTop: 12,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 14,
    overflow: 'hidden',
  },
  distributorInfoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  distributorSelectedText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#059669',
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
    fontSize: 13,
    fontWeight: '500',
    color: '#475569',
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
    fontSize: 12,
    fontWeight: '500',
    color: Colors.light.primary,
    flex: 1,
  },
});
