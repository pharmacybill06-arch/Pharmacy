import {
    Pressable,
    ScrollView,
    View,
    Text,
} from 'react-native';
import EditableField from './EditableField';
import ProductAutocomplete from '@/components/ui/ProductAutocomplete';
import UnitPickerField from '@/components/ui/UnitPickerField';
import { PACK_LABELS, BASE_UNITS } from '@/constants/units';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

import { useState, useEffect, useCallback } from 'react';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

export default function ItemRowEditor({
  item,
  onUpdate,
  onRemove,
  userId, // Required for product search
  enableProductSuggestions = true, // Feature flag
}) {
  // Maintain local string state for all editable fields
  const [fields, setFields] = useState({
    sn: item.sn?.toString() || '',
    name: item.name || '',
    manufacturer: item.manufacturer || '',
    batchNumber: item.batchNumber || '',
    expiryDate: item.expiryDate || '',
    hsnCode: item.hsnCode || '',
    quantity: item.quantity?.toString() || '',
    freeQuantity: item.freeQuantity?.toString() || '',
    unit: item.unit || '',
    mrp: item.mrp?.toString() || '',
    rate: item.rate?.toString() || '',
    discount: item.discount?.toString() || '',
    discountPercent: item.discountPercent?.toString() || '',
    sgstPercent: item.sgstPercent?.toString() || '',
    cgstPercent: item.cgstPercent?.toString() || '',
    gstPercent: item.gstPercent?.toString() || '',
    // Dual-unit capture (P3) — pre-filled from the OCR auto-suggestion, always editable
    packLabel: item.packLabel || item.suggestedPackLabel || '',
    baseUnit: item.baseUnit || item.suggestedBaseUnit || '',
    packSize: item.packSize?.toString() || item.suggestedPackSize?.toString() || '',
  });

  // Product match state
  const [isProductMatched, setIsProductMatched] = useState(item.isProductMatched || false);
  const [linkedProductId, setLinkedProductId] = useState(item.productId || null);

  // Sync local state with item prop changes
  useEffect(() => {
    setFields({
      sn: item.sn?.toString() || '',
      name: item.name || '',
      manufacturer: item.manufacturer || '',
      batchNumber: item.batchNumber || '',
      expiryDate: item.expiryDate || '',
      hsnCode: item.hsnCode || '',
      quantity: item.quantity?.toString() || '',
      freeQuantity: item.freeQuantity?.toString() || '',
      unit: item.unit || '',
      mrp: item.mrp?.toString() || '',
      rate: item.rate?.toString() || '',
      discount: item.discount?.toString() || '',
      discountPercent: item.discountPercent?.toString() || '',
      sgstPercent: item.sgstPercent?.toString() || '',
      cgstPercent: item.cgstPercent?.toString() || '',
      gstPercent: item.gstPercent?.toString() || '',
      packLabel: item.packLabel || item.suggestedPackLabel || '',
      baseUnit: item.baseUnit || item.suggestedBaseUnit || '',
      packSize: item.packSize?.toString() || item.suggestedPackSize?.toString() || '',
    });
    setIsProductMatched(item.isProductMatched || false);
    setLinkedProductId(item.productId || null);
  }, [item]);

  const handleChange = (field, value) => {
    setFields((prev) => {
      const updated = { ...prev, [field]: value };

      // Link discount % ↔ discount ₹ bidirectionally
      const qty = parseFloat(updated.quantity) || 0;
      const rate = parseFloat(updated.rate) || 0;
      const base = qty * rate;

      if (field === 'discountPercent') {
        const pct = parseFloat(value);
        if (!isNaN(pct)) {
          const amt = base > 0 ? Math.round((base * pct / 100) * 100) / 100 : 0;
          updated.discount = amt.toString();
        }
      } else if (field === 'discount') {
        const amt = parseFloat(value);
        if (!isNaN(amt)) {
          const pct = base > 0 ? Math.round((amt / base * 100) * 100) / 100 : 0;
          updated.discountPercent = pct.toString();
        }
      } else if (field === 'quantity' || field === 'rate') {
        // Recalculate discount ₹ from % when qty or rate changes
        const pct = parseFloat(updated.discountPercent) || 0;
        if (pct > 0 && base > 0) {
          const amt = Math.round((base * pct / 100) * 100) / 100;
          updated.discount = amt.toString();
        }
      }

      // Prepare object for parent update (convert to number where needed)
      const updatedForParent = {
        ...item,
        ...updated,
        sn: updated.sn === '' ? undefined : parseInt(updated.sn),
        quantity: updated.quantity === '' ? 0 : parseFloat(updated.quantity),
        freeQuantity: updated.freeQuantity === '' ? 0 : parseFloat(updated.freeQuantity),
        mrp: updated.mrp === '' ? 0 : parseFloat(updated.mrp),
        rate: updated.rate === '' ? 0 : parseFloat(updated.rate),
        discount: updated.discount === '' ? 0 : parseFloat(updated.discount),
        discountPercent: updated.discountPercent === '' ? 0 : parseFloat(updated.discountPercent),
        sgstPercent: updated.sgstPercent === '' ? 0 : parseFloat(updated.sgstPercent),
        cgstPercent: updated.cgstPercent === '' ? 0 : parseFloat(updated.cgstPercent),
        gstPercent: updated.gstPercent === '' ? 0 : parseFloat(updated.gstPercent),
        packLabel: updated.packLabel || null,
        baseUnit: updated.baseUnit || null,
        packSize: updated.packSize === '' ? null : parseInt(updated.packSize, 10) || null,
        isProductMatched,
        productId: linkedProductId,
      };
      // Calculate itemTotal if relevant field changes
      if (["quantity","rate","discount","discountPercent"].includes(field)) {
        const discountAmt = parseFloat(updated.discount) || 0;
        const calculatedTotal = qty * rate - discountAmt;
        updatedForParent.itemTotal = Math.round(calculatedTotal * 100) / 100;
      }
      onUpdate(updatedForParent);
      return updated;
    });
  };

  // Handle product selection from autocomplete
  const handleProductSelect = useCallback((product, autofillData) => {
    if (!product) return;

    setIsProductMatched(true);
    setLinkedProductId(product.id || null);

    // Update fields with autofill data
    setFields(prev => {
      const updated = {
        ...prev,
        name: autofillData.name || prev.name,
        manufacturer: autofillData.manufacturer || prev.manufacturer,
        hsnCode: autofillData.hsnCode || prev.hsnCode,
        mrp: autofillData.mrp?.toString() || prev.mrp,
        rate: autofillData.rate?.toString() || prev.rate,
        gstPercent: autofillData.gstPercent?.toString() || prev.gstPercent,
      };

      // Update parent with all changes
      const updatedForParent = {
        ...item,
        ...updated,
        sn: updated.sn === '' ? undefined : parseInt(updated.sn),
        quantity: updated.quantity === '' ? 0 : parseFloat(updated.quantity),
        freeQuantity: updated.freeQuantity === '' ? 0 : parseFloat(updated.freeQuantity),
        mrp: updated.mrp === '' ? 0 : parseFloat(updated.mrp),
        rate: updated.rate === '' ? 0 : parseFloat(updated.rate),
        discount: updated.discount === '' ? 0 : parseFloat(updated.discount),
        discountPercent: updated.discountPercent === '' ? 0 : parseFloat(updated.discountPercent),
        sgstPercent: updated.sgstPercent === '' ? 0 : parseFloat(updated.sgstPercent),
        cgstPercent: updated.cgstPercent === '' ? 0 : parseFloat(updated.cgstPercent),
        gstPercent: updated.gstPercent === '' ? 0 : parseFloat(updated.gstPercent),
        packLabel: updated.packLabel || null,
        baseUnit: updated.baseUnit || null,
        packSize: updated.packSize === '' ? null : parseInt(updated.packSize, 10) || null,
        isProductMatched: true,
        productId: product.id || null,
      };

      // Recalculate item total
      const qty = parseFloat(updated.quantity) || 0;
      const rate = parseFloat(updated.rate) || 0;
      const discount = parseFloat(updated.discount) || 0;
      updatedForParent.itemTotal = Math.round((qty * rate - discount) * 100) / 100;

      onUpdate(updatedForParent);
      return updated;
    });
  }, [item, onUpdate]);

  const calculatePreviewTotal = () => {
    // Always calculate as qty * rate - discount (no GST)
    const subtotal = item.quantity * item.rate;
    const afterDiscount = subtotal - (item.discount || 0);
    return Math.round(afterDiscount * 100) / 100;
  };

  // Fields the AI flagged as uncertain (may be from a blurry scan)
  const uncertainFields = item.uncertainFields || [];
  const isUncertain = (field) => uncertainFields.includes(field);

  return (
    <View style={styles.expandedContent}>
      {/* Product Match Badge */}
      {isProductMatched && (
        <View style={styles.productMatchBadge}>
          <MaterialIcons name="check-circle" size={16} color={Colors.light.success} />
          <Text style={styles.productMatchText}>Linked to product list</Text>
        </View>
      )}
      
      {!isProductMatched && fields.name && (
        <View style={styles.newProductBadge}>
          <MaterialIcons name="auto-awesome" size={16} color={Colors.light.primary} />
          <Text style={styles.newProductText}>Naya product hai, list me jud jayega</Text>
        </View>
      )}

      {item.needsReview && (
        <View style={styles.reviewBadgeContainer}>
          <Text style={styles.reviewBadgeIcon}>⚠️</Text>
          <View style={styles.reviewBadgeContent}>
            <Text style={styles.reviewBadgeTitle}>Needs Review</Text>
            {item.reviewReason && item.reviewReason.length > 0 && (
              item.reviewReason.map((reason, i) => (
                <Text key={i} style={styles.reviewBadgeReason}>• {reason}</Text>
              ))
            )}
          </View>
        </View>
      )}
      
      <ScrollView
        style={styles.scrollContent}
        scrollEnabled={false}
        nestedScrollEnabled={true}
      >
        <View style={styles.threeColumnRow}>
          <View style={[styles.column, {flex: 0.5}]}>
            <EditableField
              label="SN"
              value={fields.sn}
              onChangeText={(value) => handleChange('sn', value)}
              placeholder="1, 2, 3..."
              keyboardType="number-pad"
              small
            />
          </View>
          <View style={[styles.column, {flex: 2}]}>
            {enableProductSuggestions && userId ? (
              <View style={styles.autocompleteContainer}>
                <Text style={styles.fieldLabel}>Item Name & Packing *</Text>
                <ProductAutocomplete
                  userId={userId}
                  value={fields.name}
                  onChangeText={(value) => {
                    // Clear product match when user types
                    if (value !== fields.name) {
                      setIsProductMatched(false);
                      setLinkedProductId(null);
                    }
                    handleChange('name', value);
                  }}
                  onProductSelect={handleProductSelect}
                  placeholder="Medicine/product name"
                />
              </View>
            ) : (
              <EditableField
                label="Item Name & Packing *"
                value={fields.name}
                onChangeText={(value) => handleChange('name', value)}
                placeholder="Medicine/product name"
                small
              />
            )}
          </View>
          <View style={[styles.column, {flex: 1}]}>
            <EditableField
              label="MFR"
              value={fields.manufacturer}
              onChangeText={(value) => handleChange('manufacturer', value)}
              placeholder="Manufacturer"
              small
            />
          </View>
        </View>

        <View style={styles.threeColumnRow}>
          <View style={styles.column}>
            <EditableField
              label="BATCH"
              value={fields.batchNumber}
              onChangeText={(value) => handleChange('batchNumber', value)}
              placeholder="Batch"
              small
              uncertain={isUncertain('batchNumber')}
            />
          </View>
          <View style={styles.column}>
            <EditableField
              label="EXP"
              value={fields.expiryDate}
              onChangeText={(value) => handleChange('expiryDate', value)}
              placeholder="MM/YY"
              small
              uncertain={isUncertain('expiryDate')}
            />
          </View>
          <View style={styles.column}>
            <EditableField
              label="HSN"
              value={fields.hsnCode}
              onChangeText={(value) => handleChange('hsnCode', value)}
              placeholder="HSN Code"
              small
            />
          </View>
        </View>

        <View style={styles.threeColumnRow}>
          <View style={[styles.column, {flex: 1}]}>
            <EditableField
              label="QTY *"
              value={fields.quantity}
              onChangeText={(value) => handleChange('quantity', value)}
              placeholder="0"
              keyboardType="number-pad"
              small
              uncertain={isUncertain('quantity')}
            />
          </View>
          <View style={[styles.column, {flex: 1}]}>
            <EditableField
              label="FREE"
              value={fields.freeQuantity}
              onChangeText={(value) => handleChange('freeQuantity', value)}
              placeholder="0"
              keyboardType="number-pad"
              small
            />
          </View>
          <View style={[styles.column, {flex: 1}]}>
            <EditableField
              label="Unit"
              value={fields.unit}
              onChangeText={(value) => handleChange('unit', value)}
              placeholder="tabs"
              small
            />
          </View>
        </View>

        {/* Dual-unit capture (P3) — auto-suggested, one tap to confirm in the common case */}
        <View style={styles.threeColumnRow}>
          <UnitPickerField
            label="Unit 1 (pack)"
            value={fields.packLabel}
            options={PACK_LABELS}
            onChange={(value) => handleChange('packLabel', value)}
          />
          <UnitPickerField
            label="Unit 2 (base)"
            value={fields.baseUnit}
            options={BASE_UNITS}
            onChange={(value) => handleChange('baseUnit', value)}
          />
          <View style={[styles.column, { flex: 0.7 }]}>
            <EditableField
              label={`1 ${fields.packLabel || 'pack'} =`}
              value={fields.packSize}
              onChangeText={(value) => handleChange('packSize', value)}
              placeholder="10"
              keyboardType="number-pad"
              small
            />
          </View>
        </View>

        <View style={styles.threeColumnRow}>
          <View style={styles.column}>
            <EditableField
              label="MRP"
              value={fields.mrp}
              onChangeText={(value) => handleChange('mrp', value)}
              placeholder="MRP"
              keyboardType="decimal-pad"
              small
            />
          </View>
          <View style={styles.column}>
            <EditableField
              label="RATE *"
              value={fields.rate}
              onChangeText={(value) => handleChange('rate', value)}
              placeholder="0.00"
              keyboardType="decimal-pad"
              small
              uncertain={isUncertain('rate')}
            />
          </View>
          <View style={[styles.column, {flex: 0.8}]}>
            <EditableField
              label="DIS %"
              value={fields.discountPercent}
              onChangeText={(value) => handleChange('discountPercent', value)}
              placeholder="0"
              keyboardType="decimal-pad"
              small
            />
          </View>
          <View style={[styles.column, {flex: 0.8}]}>
            <EditableField
              label="DIS ₹"
              value={fields.discount}
              onChangeText={(value) => handleChange('discount', value)}
              placeholder="0.00"
              keyboardType="decimal-pad"
              small
            />
          </View>
        </View>

        <View style={styles.threeColumnRow}>
          <View style={styles.column}>
            <EditableField
              label="SGST %"
              value={fields.sgstPercent}
              onChangeText={(value) => handleChange('sgstPercent', value)}
              placeholder="5"
              keyboardType="decimal-pad"
              small
            />
          </View>
          <View style={styles.column}>
            <EditableField
              label="CGST %"
              value={fields.cgstPercent}
              onChangeText={(value) => handleChange('cgstPercent', value)}
              placeholder="5"
              keyboardType="decimal-pad"
              small
            />
          </View>
          <View style={styles.column}>
            <EditableField
              label="Total GST % *"
              value={fields.gstPercent}
              onChangeText={(value) => handleChange('gstPercent', value)}
              placeholder="10"
              keyboardType="decimal-pad"
              small
            />
          </View>
        </View>

        <View style={styles.calculationPreview}>
          <View style={styles.previewRow}>
            <Text style={styles.previewLabel}>
              Qty × Rate:
            </Text>
            <Text style={styles.previewValue}>
              ₹{(parseFloat(fields.quantity) * parseFloat(fields.rate) || 0).toFixed(2)}
            </Text>
          </View>
          <View style={styles.previewRow}>
            <Text style={styles.previewLabel}>Discount:</Text>
            <Text style={styles.previewValue}>
              ₹{(parseFloat(fields.discount) || 0).toFixed(2)}
            </Text>
          </View>
          <View style={[styles.previewRow, styles.previewTotal]}>
            <Text style={styles.previewTotalLabel}>
              Item Total (Qty × Rate - Dis):
            </Text>
            <Text style={styles.previewTotalValue}>
              ₹{(() => {
                const subtotal = (parseFloat(fields.quantity) || 0) * (parseFloat(fields.rate) || 0);
                const afterDiscount = subtotal - (parseFloat(fields.discount) || 0);
                return Math.round(afterDiscount * 100) / 100;
              })().toFixed(2)}
            </Text>
          </View>
        </View>

        <Pressable style={styles.removeButton} onPress={onRemove}>
          <Text style={styles.removeButtonText}>
            Remove Item
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = themedStyles(() => ({
  expandedContent: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingHorizontal: 12,
    paddingVertical: 16,
  },
  scrollContent: {
    gap: 12,
  },
  threeColumnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  twoColumnRow: {
    flexDirection: 'row',
    gap: 12,
  },
  column: {
    flex: 1,
  },
  singleColumnRow: {
    marginTop: 4,
  },
  calculationPreview: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 8,
    gap: 6,
  },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  previewLabel: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
  },
  previewValue: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.text,
  },
  previewTotal: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingVertical: 6,
    marginVertical: 4,
  },
  previewTotalLabel: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.black,
  },
  previewTotalValue: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  removeButton: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginVertical: 8,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.dangerLight,
    borderWidth: 1,
    borderColor: Colors.light.danger,
    alignItems: 'center',
  },
  removeButtonText: {
    color: Colors.light.danger,
    fontWeight: '600',
    fontSize: FontSize.body,
  },
  reviewBadgeContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Colors.light.warningLight,
    borderWidth: 1,
    borderColor: Colors.light.accent,
    borderRadius: Radius.sm,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  reviewBadgeIcon: {
    fontSize: FontSize.title,
  },
  reviewBadgeContent: {
    flex: 1,
    gap: 4,
  },
  reviewBadgeTitle: {
    fontWeight: '600',
    fontSize: FontSize.body,
    color: Colors.light.warning,
  },
  reviewBadgeReason: {
    fontSize: FontSize.small,
    color: Colors.light.warning,
    marginTop: 2,
  },
  productMatchBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.successLight,
    borderRadius: Radius.sm,
    padding: 8,
    marginBottom: 12,
    gap: 6,
  },
  productMatchText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.success,
  },
  newProductBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.primaryLight,
    borderRadius: Radius.sm,
    padding: 8,
    marginBottom: 12,
    gap: 6,
  },
  newProductText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  autocompleteContainer: {
    flex: 1,
  },
  fieldLabel: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
}));
