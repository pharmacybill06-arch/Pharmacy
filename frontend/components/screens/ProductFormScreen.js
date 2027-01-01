import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  ScrollView,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import PrimaryButton from '@/components/ui/PrimaryButton';
import DateField from '@/components/ui/DateField';
import UnitPickerField from '@/components/ui/UnitPickerField';
import { PACK_LABELS, BASE_UNITS } from '@/constants/units';
import { useProductCRUD } from '@/hooks/useProducts';
import { useToast } from '@/contexts/ToastContext';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Form Input Component with validation
 */
const FormField = ({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  required = false,
  error = null,
  autoFocus = false,
  inputRef,
  onSubmitEditing,
  returnKeyType = 'next',
}) => (
  <View style={styles.fieldContainer}>
    <View style={styles.labelRow}>
      <ThemedText style={styles.label}>{label}</ThemedText>
      {required && <ThemedText style={styles.required}>*</ThemedText>}
    </View>
    <TextInput
      ref={inputRef}
      style={[styles.input, error && styles.inputError]}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={Colors.light.placeholder}
      keyboardType={keyboardType}
      autoFocus={autoFocus}
      autoCapitalize="words"
      autoCorrect={false}
      onSubmitEditing={onSubmitEditing}
      returnKeyType={returnKeyType}
    />
    {error && (
      <View style={styles.errorRow}>
        <MaterialIcons name="error" size={16} color={Colors.light.danger} />
        <ThemedText style={styles.errorText}>{error}</ThemedText>
      </View>
    )}
  </View>
);

/**
 * ProductFormScreen
 * Add/Edit product form with validation
 */
export default function ProductFormScreen({
  userId,
  product = null, // null for create, object for edit
  onBack,
  onSave,
}) {
  const toast = useToast();
  const isEditing = !!product;
  
  // Form state
  const [formData, setFormData] = useState({
    name: product?.name || '',
    batchNumber: product?.batchNumber || '',
    expiryDate: product?.expiryDate || '',
    manufacturer: product?.manufacturer || '',
    quantity: product?.quantity?.toString() || '1',
    purchaseDate: product?.purchaseDate || '',
    defaultMrp: product?.defaultMrp?.toString() || '',
    defaultRate: product?.defaultRate?.toString() || '',
    ptr: product?.ptr?.toString() || '',
    notes: product?.notes || '',
    // Pack definition — drives every pack <-> base-unit conversion in Quick Sell
    packSize: product?.packSize?.toString() || '1',
    baseUnit: product?.baseUnit || 'unit',
    packLabel: product?.packLabel || 'pack',
    // Regulatory: h1/nrx force a billed sale with patient + doctor captured
    scheduleFlag: product?.scheduleFlag || 'none',
  });
  
  // Validation errors
  const [errors, setErrors] = useState({});
  
  // Refs for field navigation
  const batchRef = useRef(null);
  const expiryRef = useRef(null);
  const manufacturerRef = useRef(null);
  const quantityRef = useRef(null);
  const purchaseRef = useRef(null);
  const mrpRef = useRef(null);
  const rateRef = useRef(null);
  const ptrRef = useRef(null);
  const notesRef = useRef(null);
  
  const { createProduct, updateProduct, isLoading, error: apiError } = useProductCRUD(userId);

  // Show API errors
  useEffect(() => {
    if (apiError) {
      toast.error(apiError);
    }
  }, [apiError]);

  // Update form field
  const updateField = useCallback((field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    // Clear error when user types
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: null }));
    }
  }, [errors]);

  // Validate form
  const validate = useCallback(() => {
    const newErrors = {};
    
    // Name is required
    if (!formData.name.trim()) {
      newErrors.name = 'Item ka naam bharein';
    }
    
    // Expiry date / quantity are only captured here when creating the product's first
    // batch — once a product exists, batch data is edited per-batch (see the read-only
    // stock summary below), not as if it were a single product-level fact.
    if (!isEditing) {
      if (!formData.expiryDate.trim()) {
        newErrors.expiryDate = 'Expiry date bharein';
      }

      if (formData.quantity) {
        const qty = parseFloat(formData.quantity);
        if (isNaN(qty) || qty <= 0) {
          newErrors.quantity = 'Quantity 0 se zyada honi chahiye';
        }
      }
    }
    
    // MRP validation
    if (formData.defaultMrp) {
      const mrp = parseFloat(formData.defaultMrp);
      if (isNaN(mrp) || mrp < 0) {
        newErrors.defaultMrp = 'MRP sahi bharein';
      }
    }
    
    // Rate validation
    if (formData.defaultRate) {
      const rate = parseFloat(formData.defaultRate);
      if (isNaN(rate) || rate < 0) {
        newErrors.defaultRate = 'Rate sahi bharein';
      }
    }
    
    // PTR validation
    if (formData.ptr) {
      const ptr = parseFloat(formData.ptr);
      if (isNaN(ptr) || ptr < 0) {
        newErrors.ptr = 'PTR sahi bharein';
      }
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [formData, isEditing]);

  // Handle form submission
  const handleSubmit = useCallback(async () => {
    if (!validate()) {
      return;
    }
    
    try {
      const productData = {
        name: formData.name.trim(),
        manufacturer: formData.manufacturer.trim() || null,
        purchaseDate: formData.purchaseDate.trim() || null,
        // Batch number / expiry / quantity only apply to seeding the FIRST batch of a
        // brand-new product — once the product exists, they're edited per-batch, not
        // as a single product-level fact, so they're omitted from edit-mode payloads.
        ...(isEditing
          ? {}
          : {
              batchNumber: formData.batchNumber.trim() || null,
              expiryDate: formData.expiryDate.trim(),
              quantity: formData.quantity ? parseFloat(formData.quantity) : 1,
            }),
        defaultMrp: formData.defaultMrp ? parseFloat(formData.defaultMrp) : null,
        defaultRate: formData.defaultRate ? parseFloat(formData.defaultRate) : null,
        ptr: formData.ptr ? parseFloat(formData.ptr) : null,
        notes: formData.notes.trim() || null,
        packSize: formData.packSize ? parseInt(formData.packSize, 10) : 1,
        baseUnit: formData.baseUnit.trim() || 'unit',
        packLabel: formData.packLabel.trim() || 'pack',
        scheduleFlag: formData.scheduleFlag || 'none',
      };
      
      let savedProduct;
      if (isEditing) {
        savedProduct = await updateProduct(product.id, productData);
      } else {
        savedProduct = await createProduct(productData);
      }
      
      onSave?.(savedProduct);
    } catch (err) {
      // Error is handled by the hook
    }
  }, [formData, validate, isEditing, product, createProduct, updateProduct, onSave]);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar
          title={isEditing ? 'Edit Product' : 'Add Product'}
          onBack={onBack}
        />
        
        <KeyboardAvoidingView
          style={styles.keyboardView}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
        >
          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Card style={styles.formCard}>
              <ThemedText style={styles.sectionTitle}>Item Details</ThemedText>
              <ThemedText style={styles.sectionSubtitle}>Expiry yaad rakhne ke liye item ki jaankari bharein</ThemedText>
              
              <FormField
                label="Item Name"
                value={formData.name}
                onChangeText={(v) => updateField('name', v)}
                placeholder="e.g., Paracetamol 500mg"
                required
                error={errors.name}
                autoFocus={!isEditing}
                onSubmitEditing={() => batchRef.current?.focus()}
              />
              
              {isEditing ? (
                <View style={styles.stockSummaryBox}>
                  <MaterialIcons name="layers" size={20} color={Colors.light.primary} />
                  <View style={{ flex: 1 }}>
                    <ThemedText style={styles.stockSummaryText}>
                      {product?.batchSummary
                        ? `${product.batchSummary.batchCount} batch${product.batchSummary.batchCount === 1 ? '' : 'es'} · ${product.batchSummary.stockLabel} in stock`
                        : 'Stock ki jaankari nahi mili'}
                    </ThemedText>
                    <ThemedText style={styles.stockSummaryHint}>
                      Batch, expiry aur qty har batch ki alag hai. Inhe purchase bill se theek karein.
                    </ThemedText>
                  </View>
                </View>
              ) : (
                <>
                  <FormField
                    label="Batch Number"
                    value={formData.batchNumber}
                    onChangeText={(v) => updateField('batchNumber', v)}
                    placeholder="e.g., B12345"
                    inputRef={batchRef}
                    onSubmitEditing={() => expiryRef.current?.focus()}
                  />

                  <DateField
                    label="Expiry Date"
                    value={formData.expiryDate}
                    onChange={(v) => updateField('expiryDate', v)}
                    placeholder="Select expiry date"
                    required
                    error={errors.expiryDate}
                  />
                </>
              )}

              <FormField
                label="Manufacturer"
                value={formData.manufacturer}
                onChangeText={(v) => updateField('manufacturer', v)}
                placeholder="e.g., ABC Pharma"
                inputRef={manufacturerRef}
                onSubmitEditing={() => (isEditing ? purchaseRef.current?.focus() : quantityRef.current?.focus())}
              />

              {isEditing ? (
                <DateField
                  label="Purchase Date"
                  value={formData.purchaseDate}
                  onChange={(v) => updateField('purchaseDate', v)}
                  placeholder="Select purchase date"
                />
              ) : (
                <View style={styles.row}>
                  <View style={styles.halfField}>
                    <FormField
                      label="Quantity"
                      value={formData.quantity}
                      onChangeText={(v) => updateField('quantity', v)}
                      placeholder="1"
                      keyboardType="decimal-pad"
                      error={errors.quantity}
                      inputRef={quantityRef}
                      onSubmitEditing={() => purchaseRef.current?.focus()}
                    />
                  </View>
                  <View style={styles.halfField}>
                    <DateField
                      label="Purchase Date"
                      value={formData.purchaseDate}
                      onChange={(v) => updateField('purchaseDate', v)}
                      placeholder="Select purchase date"
                    />
                  </View>
                </View>
              )}
            </Card>

            <Card style={styles.formCard}>
              <ThemedText style={styles.sectionTitle}>Pack & Schedule</ThemedText>

              <View style={styles.row}>
                <UnitPickerField
                  label="Unit 1 (pack)"
                  value={formData.packLabel}
                  options={PACK_LABELS}
                  onChange={(v) => updateField('packLabel', v)}
                />
                <UnitPickerField
                  label="Unit 2 (base)"
                  value={formData.baseUnit}
                  options={BASE_UNITS}
                  onChange={(v) => updateField('baseUnit', v)}
                />
              </View>

              <FormField
                label={`Conversion — 1 ${formData.packLabel || 'pack'} = __ ${formData.baseUnit || 'unit'}(s)`}
                value={formData.packSize}
                onChangeText={(v) => updateField('packSize', v)}
                placeholder="e.g., 15"
                keyboardType="number-pad"
                error={errors.packSize}
              />

              <ThemedText style={styles.scheduleHint}>
                1 {formData.packLabel || 'pack'} = {formData.packSize || 1}{' '}
                {formData.baseUnit || 'unit'}
                {String(formData.packSize) === '1' ? '' : 's'}. Stock is always counted in{' '}
                {formData.baseUnit || 'unit'}s.
              </ThemedText>

              {/* Schedule selector — drives the forced billing flow */}
              <ThemedText style={styles.scheduleLabel}>Schedule</ThemedText>
              <View style={styles.scheduleRow}>
                {[
                  { key: 'none', label: 'None' },
                  { key: 'h1', label: 'H1' },
                  { key: 'nrx', label: 'NRX' },
                ].map((option) => {
                  const selected = formData.scheduleFlag === option.key;
                  const restricted = option.key !== 'none';
                  return (
                    <Pressable
                      key={option.key}
                      style={[
                        styles.scheduleOption,
                        selected && (restricted ? styles.scheduleOptionRestricted : styles.scheduleOptionActive),
                      ]}
                      onPress={() => updateField('scheduleFlag', option.key)}
                    >
                      <ThemedText
                        style={[
                          styles.scheduleOptionText,
                          selected && (restricted ? styles.scheduleOptionTextRestricted : styles.scheduleOptionTextActive),
                        ]}
                      >
                        {option.label}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
              {formData.scheduleFlag !== 'none' && (
                <ThemedText style={styles.scheduleWarning}>
                  Is medicine ki sale me patient aur doctor ka naam zaroori hai, aur bill turant banta hai.
                </ThemedText>
              )}
            </Card>

            <Card style={styles.formCard}>
              <ThemedText style={styles.sectionTitle}>Pricing</ThemedText>
              
              <View style={styles.row}>
                <View style={styles.halfField}>
                  <FormField
                    label="MRP (₹)"
                    value={formData.defaultMrp}
                    onChangeText={(v) => updateField('defaultMrp', v)}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                    error={errors.defaultMrp}
                    inputRef={mrpRef}
                    onSubmitEditing={() => rateRef.current?.focus()}
                  />
                </View>
                <View style={styles.halfField}>
                  <FormField
                    label="Rate (₹)"
                    value={formData.defaultRate}
                    onChangeText={(v) => updateField('defaultRate', v)}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                    error={errors.defaultRate}
                    inputRef={rateRef}
                    onSubmitEditing={() => ptrRef.current?.focus()}
                  />
                </View>
              </View>
              
              <FormField
                label="PTR (₹)"
                value={formData.ptr}
                onChangeText={(v) => updateField('ptr', v)}
                placeholder="0.00"
                keyboardType="decimal-pad"
                error={errors.ptr}
                inputRef={ptrRef}
                onSubmitEditing={() => notesRef.current?.focus()}
              />
            </Card>
            
            <Card style={styles.formCard}>
              <ThemedText style={styles.sectionTitle}>Additional Notes</ThemedText>
              
              <View style={styles.fieldContainer}>
                <View style={styles.labelRow}>
                  <ThemedText style={styles.label}>Notes</ThemedText>
                </View>
                <TextInput
                  ref={notesRef}
                  style={styles.notesInput}
                  value={formData.notes}
                  onChangeText={(v) => updateField('notes', v)}
                  placeholder="Add any additional notes..."
                  placeholderTextColor={Colors.light.placeholder}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                  returnKeyType="done"
                  onSubmitEditing={handleSubmit}
                />
              </View>
            </Card>
            
            {/* Info Card */}
            <View style={styles.infoCard}>
              <MaterialIcons name="info-outline" size={20} color={Colors.light.textMuted} />
              <ThemedText style={styles.infoText}>
                Save karne ke baad ye item Products me dikhega.
              </ThemedText>
            </View>
          </ScrollView>
          
          {/* Submit Button */}
          <View style={styles.buttonContainer}>
            <PrimaryButton
              title={isEditing ? 'Save Changes' : 'Add Product'}
              onPress={handleSubmit}
              icon={isEditing ? 'check' : 'add'}
              loading={isLoading}
              disabled={isLoading}
            />
          </View>
        </KeyboardAvoidingView>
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
  keyboardView: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingTop: 24,
    paddingBottom: 32,
  },
  formCard: {
    padding: 18,
    marginBottom: 12,
    borderRadius: Radius.md,
  },
  sectionTitle: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.textMuted,
    textTransform: 'uppercase',
    marginBottom: 12,
  },
  sectionSubtitle: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.textMuted,
    marginBottom: 16,
  },
  fieldContainer: {
    marginBottom: 16,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  label: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  required: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.danger,
    marginLeft: 2,
  },
  input: {
    backgroundColor: Colors.light.surface,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  inputError: {
    borderColor: Colors.light.danger,
    backgroundColor: Colors.light.dangerLight,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 4,
  },
  errorText: {
    fontSize: FontSize.small,
    color: Colors.light.danger,
    fontWeight: '500',
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  halfField: {
    flex: 1,
  },

  stockSummaryBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.light.primaryLight,
    borderRadius: Radius.md,
    padding: 13,
    marginBottom: 14,
  },
  stockSummaryText: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.text,
  },
  stockSummaryHint: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.textMuted,
    marginTop: 3,
  },

  // Pack & Schedule
  scheduleHint: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    fontWeight: '500',
    marginTop: -4,
    marginBottom: 14,
  },
  scheduleLabel: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  scheduleRow: {
    flexDirection: 'row',
    gap: 8,
  },
  scheduleOption: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: Radius.sm,
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
  },
  scheduleOptionActive: {
    backgroundColor: Colors.light.primaryLight,
    borderColor: Colors.light.primary,
  },
  scheduleOptionRestricted: {
    backgroundColor: Colors.light.dangerLight,
    borderColor: Colors.light.danger,
  },
  scheduleOptionText: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.textMuted,
  },
  scheduleOptionTextActive: {
    color: Colors.light.primary,
  },
  scheduleOptionTextRestricted: {
    color: Colors.light.danger,
  },
  scheduleWarning: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.danger,
    marginTop: 10,
  },
  notesInput: {
    backgroundColor: Colors.light.surface,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: FontSize.body,
    fontWeight: '500',
    color: Colors.light.text,
    minHeight: 100,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Colors.light.primaryLight,
    padding: 14,
    borderRadius: Radius.md,
    gap: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  infoText: {
    flex: 1,
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
  },
  buttonContainer: {
    padding: 16,
    paddingBottom: Platform.OS === 'ios' ? 32 : 16,
    backgroundColor: Colors.light.card,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
}));
