import React, { useEffect, useState } from 'react';
import { View, Modal } from 'react-native';
import BillFormScreen from '@/components/screens/BillFormScreen';
import Toast from '@/components/ui/Toast';
import LoadingOverlay from '@/components/ui/LoadingOverlay';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import DistributorFormScreen from '@/components/screens/DistributorFormScreen';
import { billApi, distributorApi } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import {
  calculateParseConfidence,
  formatParsedDataForForm,
  getItemsNeedingReview,
  parseOcrText,
} from './bill-parser';
import { formatDDMMYYYY } from '@/utils/dateFormat';
import { checkBillHeader, DATE_MESSAGES } from '@/utils/dateRules';
import { isFlaggedPending } from './review';

/**
 * BillFormRedesigned Component
 * This is a wrapper that maintains all existing BillForm logic
 * but uses the new redesigned UI from BillFormScreen
 * 
 * USAGE: Replace BillForm import with this component
 * import BillFormRedesigned from '@/components/bill-form/BillFormRedesigned';
 */
export default function BillFormRedesigned({
  ocrText,
  onSubmit,
  onSaveDraft,
  onCancel,
  initialData,
  // Shown next to the invoice fields so the user can read them off the bill
  billImageUri = null,
  // { invoiceNumber?, invoiceDate?, dueDate? } from a server rejection
  serverFieldErrors = {},
  // Editing an already-saved bill: no per-row checks, no "shak" highlight
  editMode = false,
}) {
  const { user } = useAuth();
  const userId = user?.id;
  const userShopName = user?.shopName || '';

  console.log('[BillFormRedesigned] User shop name:', JSON.stringify(userShopName), '| User object keys:', user ? Object.keys(user) : 'null');
  console.log('[BillFormRedesigned] User full:', JSON.stringify({ id: user?.id, name: user?.name, shopName: user?.shopName, shop: user?.shop }));

  // Helper: check if a string matches the user's shop name (fuzzy)
  const isUserShopName = (text) => {
    if (!text) return false;
    // Collect all names that belong to the user
    const shopNames = [userShopName, user?.name].filter(Boolean);
    if (shopNames.length === 0) return false;

    const normalize = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
    const textNorm = normalize(text);
    if (!textNorm) return false;

    for (const shopName of shopNames) {
      const shopNorm = normalize(shopName);
      if (!shopNorm) continue;

      // Exact match
      if (shopNorm === textNorm) {
        console.log(`[ShopNameFilter] EXACT MATCH: "${text}" == user's "${shopName}"`);
        return true;
      }
      // One contains the other (only if the shorter one is at least 4 chars to avoid false positives)
      const shorter = shopNorm.length < textNorm.length ? shopNorm : textNorm;
      const longer = shopNorm.length < textNorm.length ? textNorm : shopNorm;
      if (shorter.length >= 4 && longer.includes(shorter)) {
        console.log(`[ShopNameFilter] CONTAINS MATCH: "${text}" ~ user's "${shopName}"`);
        return true;
      }
      // Word overlap: if >50% of the words in shopName appear in the text
      const shopWords = shopNorm.split(/\s+/).filter(w => w.length >= 3);
      const textWords = textNorm.split(/\s+/).filter(w => w.length >= 3);
      if (shopWords.length > 0) {
        const matchCount = shopWords.filter(w => textWords.includes(w) || textNorm.includes(w)).length;
        if (matchCount > 0 && matchCount >= Math.ceil(shopWords.length * 0.5)) {
          console.log(`[ShopNameFilter] WORD MATCH (${matchCount}/${shopWords.length}): "${text}" ~ user's "${shopName}"`);
          return true;
        }
      }
    }
    return false;
  };

  // Filter out user's own shop name from parsed OCR data
  const filterShopNameFromData = (data) => {
    const filtered = { ...data };
    // Clear pharmacyName if it matches the user's shop
    if (isUserShopName(filtered.pharmacyName)) {
      console.log('[BillFormRedesigned] Filtered out user shop name from pharmacyName:', filtered.pharmacyName);
      filtered.pharmacyName = '';
    }
    // Also clear distributor name if it matches the user's shop
    if (filtered.distributor && isUserShopName(filtered.distributor?.name)) {
      console.log('[BillFormRedesigned] Filtered out user shop name from distributor:', filtered.distributor.name);
      filtered.distributor = { ...filtered.distributor, name: '' };
    }
    return filtered;
  };

  // Filter initial pharmacyName if it matches the user's own shop
  const initPharmacyName = initialData?.pharmacyName || '';
  const filteredInitPharmacyName = isUserShopName(initPharmacyName) ? '' : initPharmacyName;

  const [formData, setFormData] = useState({
    pharmacyName: filteredInitPharmacyName,
    shopAddress: initialData?.shopAddress || '',
    phoneNumbers: initialData?.phoneNumbers || '',
    gstin: initialData?.gstin || '',
    dlNumber: initialData?.dlNumber || '',
    distributorId: initialData?.distributorId || null,
    invoiceNumber: initialData?.invoiceNumber || '',
    // Dates are shown and edited as DD-MM-YYYY. initialData carries DD-MM-YYYY from the
    // AI parse, but an ISO timestamp when an already-saved bill is reopened for editing.
    invoiceDate: formatDDMMYYYY(initialData?.invoiceDate) || '',
    dueDate: formatDDMMYYYY(initialData?.dueDate) || '',
    paymentType: initialData?.paymentType || '',
    // Always typed by the user from the bill, never pre-filled from a scan or a file: it is
    // what goes in the khata, and what the line amounts are checked against.
    grandTotal: editMode && initialData?.grandTotal != null ? String(initialData.grandTotal) : '',
    items: initialData?.items || [],
  });

  const [parseLoading, setParseLoading] = useState(false);
  const [, setParseError] = useState(null);
  const [parseConfidence, setParseConfidence] = useState(null);
  const [itemsNeedingManualReview, setItemsNeedingManualReview] = useState(0);
  const [imageQualityWarning, setImageQualityWarning] = useState(null);
  const [headerUncertainFields, setHeaderUncertainFields] = useState([]);

  // Distributor state
  const [selectedDistributor, setSelectedDistributor] = useState(initialData?.distributor || null);
  const [distributorSearchQuery, setDistributorSearchQuery] = useState(
    isUserShopName(initialData?.pharmacyName) ? '' : (initialData?.pharmacyName || '')
  );
  const [showAddDistributorModal, setShowAddDistributorModal] = useState(false);
  const [newDistributorName, setNewDistributorName] = useState('');
  
  // Distributor mode: 'search' (name autocomplete) or 'gst' (GST number lookup)
  const [distributorMode, setDistributorMode] = useState('search');

  // Toast state
  const [toast, setToast] = useState({ visible: false, message: '', type: 'info', title: '' });

  // Confirm dialog state for item removal
  const [removeDialog, setRemoveDialog] = useState({ visible: false, itemIndex: null });
  // Invoice date older than 12 months: warn, let the user confirm and save
  const [oldDateDialog, setOldDateDialog] = useState(false);
  // "X rows me shak hai" is asked once per bill, never again after that
  const [reviewDialog, setReviewDialog] = useState({ visible: false, count: 0 });
  const [reviewAsked, setReviewAsked] = useState(false);
  // Bumped to ask BillFormScreen to scroll to a row: { index, nonce }
  const [focusItem, setFocusItem] = useState(null);

  const showToast = (message, type = 'info', title = '') => {
    setToast({ visible: true, message, type, title });
  };

  const hideToast = () => {
    setToast({ ...toast, visible: false });
  };

  // MRP the same batches had on earlier bills, for the "MRP alag hai" warning
  const batchList = editMode
    ? ''
    : JSON.stringify(formData.items.map(({ name, batchNumber }) => ({ name, batchNumber })));
  const [previousMrps, setPreviousMrps] = useState({ key: '', mrps: [] });
  useEffect(() => {
    if (!userId || !batchList || !/"batchNumber":"[^"]/.test(batchList)) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      billApi
        .getPreviousMrps(userId, JSON.parse(batchList))
        .then((res) => current && setPreviousMrps({ key: batchList, mrps: res.mrps || [] }))
        .catch(() => {}); // only a warning: the bill can be saved without it
    }, 600);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [userId, batchList]);

  // Parse OCR text via the backend AI parser when provided
  useEffect(() => {
    // If initialData already has items (e.g. from CSV/Excel import), skip AI parsing
    if (initialData && initialData.items && initialData.items.length > 0) {
      console.log('[BillFormRedesigned] Using pre-parsed initialData (CSV/Excel or edit mode), skipping AI parse');
      // Still filter out the user's own shop name from pre-parsed data
      const filteredData = filterShopNameFromData(initialData);
      if (filteredData.pharmacyName !== initialData.pharmacyName) {
        setFormData((prev) => ({ ...prev, pharmacyName: filteredData.pharmacyName }));
        setDistributorSearchQuery(filteredData.pharmacyName);
      }
      return;
    }

    if (!ocrText || ocrText.trim().length === 0) {
      console.log('[BillFormRedesigned] No OCR text provided, skipping AI parsing');
      return;
    }

    const parseOcrTextIntegration = async () => {
      try {
        console.log(`[BillFormRedesigned] Starting AI parsing - OCR text length: ${ocrText.length} characters`);
        setParseLoading(true);
        setParseError(null);

        const parsedData = await parseOcrText(ocrText);
        const formattedData = formatParsedDataForForm(parsedData);
        // Filter out the user's own shop name from extracted data
        const filteredData = filterShopNameFromData(formattedData);
        const confidence = calculateParseConfidence(parsedData);
        const reviewItems = getItemsNeedingReview(filteredData.items);

        setParseConfidence(confidence);
        setItemsNeedingManualReview(reviewItems.length);

        // Surface validation signals from parsed response
        if (parsedData.headerUncertainFields && parsedData.headerUncertainFields.length > 0) {
          setHeaderUncertainFields(parsedData.headerUncertainFields);
        }
        if (parsedData.imageQuality && parsedData.imageQuality.isBlurry) {
          setImageQualityWarning(
            parsedData.imageQuality.suggestion || 'Photo dhundhli hai. Dobara khinch lein.'
          );
        }

        // Update distributor search query with filtered name
        setDistributorSearchQuery(filteredData.pharmacyName || '');

        setFormData((prev) => ({
          ...prev,
          ...filteredData,
          items: filteredData.items,
        }));

        console.log('[BillFormRedesigned] AI parsing successful. Items:', formattedData.items.length);

        setParseLoading(false);
        
        // Show success toast
        showToast(
          (() => {
            const uncertainCount = (parsedData.headerUncertainFields || []).length + reviewItems.length;
            return `${formattedData.items.length} items mile${uncertainCount > 0 ? `, ${uncertainCount} jagah check karein` : ''}`;
          })(),
          parsedData.imageQuality && parsedData.imageQuality.isBlurry ? 'warning' : 'success',
          parsedData.imageQuality && parsedData.imageQuality.isBlurry ? 'Low Image Quality' : 'Scan Complete'
        );
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Kuch gadbad ho gayi';
        console.error('[BillFormRedesigned] AI parsing failed:', errorMessage, error);
        setParseError(errorMessage);
        setParseLoading(false);

        // Show error toast
        showToast(
          'Bill padha nahi gaya. Aap ise khud bhar sakte hain.',
          'error',
          'Scan Failed'
        );
      }
    };

    parseOcrTextIntegration();
  }, [ocrText]);

  const updatePharmacyDetails = (details) => {
    setFormData((prev) => ({ ...prev, ...details }));
  };

  const updateInvoiceMetadata = (metadata) => {
    setFormData((prev) => ({ ...prev, ...metadata }));
  };

  const updateItems = (items) => {
    setFormData((prev) => ({ ...prev, items }));
  };

  const numericItemFields = new Set([
    'quantity',
    'freeQuantity',
    'packSize',
  ]);

  const formatExpiryDateInput = (value) => {
    const digits = String(value || '').replace(/\D/g, '').slice(0, 4);
    if (digits.length <= 2) return digits;
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  };

  const updateItemCell = (index, field, value) => {
    setFormData((prev) => ({
      ...prev,
      items: prev.items.map((item, itemIndex) => {
        if (itemIndex !== index) return item;

        const cellValue = field === 'expiryDate' ? formatExpiryDateInput(value) : value;
        const numericValue = Number(cellValue);
        const parsedValue = numericItemFields.has(field)
          ? cellValue === '' || Number.isNaN(numericValue)
            ? ''
            : numericValue
          : cellValue;

        // The user typed in this row, so they have looked at it: it counts as checked.
        const updatedItem = {
          ...item,
          [field]: parsedValue,
          humanVerified: true,
        };

        return updatedItem;
      }),
    }));
  };

  const updateItemPrice = (index, field, value) => {
    setFormData((prev) => ({
      ...prev,
      items: prev.items.map((item, i) =>
        i === index ? { ...item, linePrice: { ...item.linePrice, [field]: value } } : item
      ),
    }));
  };

  const markItemVerified = (index) => {
    setFormData((prev) => ({
      ...prev,
      items: prev.items.map((item, itemIndex) =>
        itemIndex === index
          ? { ...item, humanVerified: true }
          : item
      ),
    }));
  };

  // Distributor handlers
  const handleDistributorSearchChange = (text) => {
    setDistributorSearchQuery(text);
    // Also update pharmacyName for backward compatibility
    setFormData((prev) => ({ ...prev, pharmacyName: text }));
  };

  const handleDistributorSelect = (distributor) => {
    setSelectedDistributor(distributor);
    if (distributor) {
      setDistributorSearchQuery(distributor.name);
      setFormData((prev) => ({
        ...prev,
        distributorId: distributor.id,
        pharmacyName: distributor.name,
        gstin: distributor.gstin || prev.gstin,
        phoneNumbers: distributor.phone || prev.phoneNumbers,
        shopAddress: distributor.address || prev.shopAddress,
        dlNumber: distributor.dlNumber || prev.dlNumber,
      }));
    } else {
      setFormData((prev) => ({
        ...prev,
        distributorId: null,
      }));
    }
  };

  const handleAddNewDistributor = (name) => {
    setNewDistributorName(name);
    setShowAddDistributorModal(true);
  };

  const handleDistributorCreated = async (distributorData) => {
    if (!distributorData || !userId) {
      setShowAddDistributorModal(false);
      return;
    }
    
    try {
      // Create the distributor via API
      const response = await distributorApi.createDistributor(userId, distributorData);
      
      if (response.success && response.data) {
        const newDistributor = response.data;
        setShowAddDistributorModal(false);
        setSelectedDistributor(newDistributor);
        setDistributorSearchQuery(newDistributor.name);
        setFormData((prev) => ({
          ...prev,
          distributorId: newDistributor.id,
          pharmacyName: newDistributor.name,
          gstin: newDistributor.gstin || '',
          phoneNumbers: newDistributor.phone || '',
          shopAddress: newDistributor.address || '',
          dlNumber: newDistributor.dlNumber || '',
        }));
        showToast('Distributor jud gaya aur chun liya', 'success', 'Success');
      } else {
        showToast(response.message || 'Distributor nahi jud paya', 'error', 'Error');
      }
    } catch (error) {
      console.error('Error creating distributor:', error);
      showToast(error.message || 'Distributor nahi jud paya', 'error', 'Error');
      setShowAddDistributorModal(false);
    }
  };

  const handleAddItem = () => {
    // Add a new empty item
    const newItem = {
      name: '',
      quantity: 1,
      batchNumber: '',
      expiryDate: '',
      // Typed by the user, not read by the AI: nothing to doubt
      humanVerified: true,
      needsReview: false,
    };
    updateItems([...formData.items, newItem]);
  };

  // GST Lookup handlers
  const handleGstLookupDistributorFound = async (distributorData) => {
    if (!distributorData) return;

    const { name, gstin, address, phone, dlNumber, email } = distributorData;
    
    // Try to find existing distributor with this GSTIN first
    if (userId && gstin) {
      try {
        const searchResult = await distributorApi.searchDistributors(userId, gstin);
        const existingDistributors = searchResult?.distributors || [];
        
        if (existingDistributors.length > 0) {
          // Found existing distributor with this GSTIN - select it
          const existing = existingDistributors[0];
          setSelectedDistributor(existing);
          setDistributorSearchQuery(existing.name);
          setFormData((prev) => ({
            ...prev,
            distributorId: existing.id,
            pharmacyName: existing.name,
            gstin: existing.gstin || gstin,
            phoneNumbers: existing.phone || phone || '',
            shopAddress: existing.address || address || '',
            dlNumber: existing.dlNumber || dlNumber || '',
          }));
          showToast(`GSTIN se "${existing.name}" mil gaya`, 'success', 'Distributor Found');
          return;
        }
      } catch (err) {
        console.log('[GST Lookup] Search for existing distributor failed, will create new:', err.message);
      }
    }

    // No existing distributor found - create virtual selection from API data
    const gstDistributor = {
      id: null, // Will be created when bill is saved
      name: name || '',
      gstin: gstin || '',
      address: address || '',
      phone: phone || '',
      dlNumber: dlNumber || '',
      email: email || '',
      _fromGstLookup: true, // Flag to indicate this came from GST lookup
    };

    setSelectedDistributor(gstDistributor);
    setDistributorSearchQuery(gstDistributor.name);
    setFormData((prev) => ({
      ...prev,
      pharmacyName: gstDistributor.name,
      gstin: gstDistributor.gstin,
      shopAddress: gstDistributor.address,
      phoneNumbers: gstDistributor.phone,
      dlNumber: gstDistributor.dlNumber,
    }));

    showToast(`GST se jaankari aa gayi: ${gstDistributor.name}`, 'success', 'GST Lookup');
  };

  const handleGstLookupError = (errorMsg) => {
    showToast(errorMsg || 'GST se jaankari nahi mili', 'error', 'Lookup Failed');
  };

  const handleDistributorModeChange = (mode) => {
    setDistributorMode(mode);
  };

  const handleRemoveItem = (index) => {
    setRemoveDialog({ visible: true, itemIndex: index });
  };

  const confirmRemoveItem = () => {
    if (removeDialog.itemIndex === null) return;
    
    const updatedItems = formData.items.filter((_, index) => index !== removeDialog.itemIndex);
    updateItems(updatedItems);
    setRemoveDialog({ visible: false, itemIndex: null });
    
    // Show success toast
    showToast('Item bill se hat gaya', 'success', 'Item Removed');
  };

  const cancelRemoveItem = () => {
    setRemoveDialog({ visible: false, itemIndex: null });
  };

  const handleSaveDraft = () => {
    if (onSaveDraft) {
      onSaveDraft(formData);
    }
  };

  // Rows the AI flagged that the user has neither ticked nor edited
  const pendingFlaggedIndexes = editMode
    ? []
    : formData.items.reduce((acc, item, i) => (isFlaggedPending(item) ? [...acc, i] : acc), []);

  // Runs after the "shak" prompt (or when there is nothing to ask)
  const continueSubmit = () => {
    const { oldDateWarning } = checkBillHeader(formData);
    if (oldDateWarning) {
      setOldDateDialog(true);
      return;
    }
    onSubmit(formData);
  };

  const handleSubmit = () => {
    // Invoice number + date are mandatory and must be possible dates.
    const { errors } = checkBillHeader(formData);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      showToast(firstError, 'error', 'Bill Details');
      return;
    }

    // Row checks never block saving. Flagged rows left unseen get one reminder.
    if (pendingFlaggedIndexes.length > 0 && !reviewAsked) {
      setReviewAsked(true);
      setReviewDialog({ visible: true, count: pendingFlaggedIndexes.length });
      return;
    }

    continueSubmit();
  };

  return (
    <View style={{ flex: 1 }}>
      <BillFormScreen
        formData={formData}
        onUpdatePharmacyDetails={updatePharmacyDetails}
        onUpdateInvoiceMetadata={updateInvoiceMetadata}
        onUpdateItems={updateItems}
        onAddItem={handleAddItem}
        onUpdateItemCell={updateItemCell}
        onUpdateItemPrice={updateItemPrice}
        previousMrps={previousMrps.key === batchList ? previousMrps.mrps : []}
        onRemoveItem={handleRemoveItem}
        onVerifyItem={markItemVerified}
        onSubmit={handleSubmit}
        onSaveDraft={onSaveDraft ? handleSaveDraft : undefined}
        onCancel={onCancel}
        parseLoading={parseLoading}
        parseConfidence={parseConfidence}
        itemsNeedingManualReview={itemsNeedingManualReview}
        imageQualityWarning={imageQualityWarning}
        headerUncertainFields={headerUncertainFields}
        // Distributor props
        selectedDistributor={selectedDistributor}
        distributorSearchQuery={distributorSearchQuery}
        onDistributorSearchChange={handleDistributorSearchChange}
        onDistributorSelect={handleDistributorSelect}
        onAddNewDistributor={handleAddNewDistributor}
        // GST Lookup props
        onGstLookupDistributorFound={handleGstLookupDistributorFound}
        onGstLookupError={handleGstLookupError}
        distributorMode={distributorMode}
        onDistributorModeChange={handleDistributorModeChange}
        billImageUri={billImageUri}
        serverFieldErrors={serverFieldErrors}
        editMode={editMode}
        focusItem={focusItem}
      />

      <ConfirmDialog
        visible={reviewDialog.visible}
        title="Check These Rows"
        message={`${reviewDialog.count} row${reviewDialog.count === 1 ? '' : 's'} me shak hai. Dekh liya?`}
        type="warning"
        confirmText="Save"
        cancelText="Show Rows"
        onConfirm={() => {
          setReviewDialog({ visible: false, count: 0 });
          continueSubmit();
        }}
        onCancel={() => {
          setReviewDialog({ visible: false, count: 0 });
          if (pendingFlaggedIndexes.length > 0) {
            setFocusItem({ index: pendingFlaggedIndexes[0], nonce: Date.now() });
          }
        }}
      />

      <ConfirmDialog
        visible={oldDateDialog}
        title="Old Date"
        message={DATE_MESSAGES.oldInvoice}
        type="warning"
        confirmText="Save"
        cancelText="Change Date"
        onConfirm={() => {
          setOldDateDialog(false);
          onSubmit(formData, { confirmOldDate: true });
        }}
        onCancel={() => setOldDateDialog(false)}
      />

      {/* Loading Overlay for AI parsing */}
      <LoadingOverlay
        visible={parseLoading}
        message="Reading Bill"
        submessage="Bill padha ja raha hai..."
      />

      {/* Toast Notifications */}
      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        title={toast.title}
        onHide={hideToast}
        duration={4000}
      />

      {/* Confirm Dialog for Item Removal */}
      <ConfirmDialog
        visible={removeDialog.visible}
        title="Remove Item?"
        message="Ye item bill se hat jayega. Ye wapas nahi hoga."
        type="danger"
        confirmText="Remove"
        cancelText="Keep"
        onConfirm={confirmRemoveItem}
        onCancel={cancelRemoveItem}
      />

      {/* Add Distributor Modal */}
      <Modal
        visible={showAddDistributorModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowAddDistributorModal(false)}
      >
        <DistributorFormScreen
          initialData={{ name: newDistributorName }}
          onSave={handleDistributorCreated}
          onCancel={() => setShowAddDistributorModal(false)}
        />
      </Modal>
    </View>
  );
}
