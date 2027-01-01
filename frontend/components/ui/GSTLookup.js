import React, { useState, useCallback } from 'react';
import {
  View,
  TextInput,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { gstinApi } from '@/services/api';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * GSTLookup Component
 * Allows user to enter a GST number and fetch distributor info from Sandbox API
 * 
 * @param {function} onDistributorFound - Called with { name, gstin, address, phone, dlNumber, email } + full API data
 * @param {function} onError - Called with error message string
 * @param {string} initialGstin - Pre-fill GSTIN value
 */
export default function GSTLookup({ onDistributorFound, onError, initialGstin = '' }) {
  const [gstin, setGstin] = useState(initialGstin);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  // Format GSTIN as user types (uppercase, max 15 chars)
  const handleGstinChange = useCallback((text) => {
    const cleaned = text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
    setGstin(cleaned);
    // Clear previous results when user edits
    if (result || error) {
      setResult(null);
      setError(null);
    }
  }, [result, error]);

  const handleLookup = useCallback(async () => {
    if (!gstin || gstin.length !== 15) {
      const msg = '15 akshar ka sahi GSTIN bharein';
      setError(msg);
      onError?.(msg);
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await gstinApi.lookupGstin(gstin);

      if (response.success && response.valid && response.data) {
        setResult(response.data);
        // Pass distributor-ready data to parent
        onDistributorFound?.({
          ...response.data.distributor,
          // Also pass full API response for display
          _apiData: response.data,
        });
      } else if (response.success && !response.valid) {
        const msg = response.message || 'Ye GSTIN GST records me nahi mila';
        setError(msg);
        onError?.(msg);
      } else {
        const msg = response.error || 'GSTIN check nahi hua';
        setError(msg);
        onError?.(msg);
      }
    } catch (err) {
      const msg = err.message || 'GST check nahi hua. Dobara try karein.';
      setError(msg);
      onError?.(msg);
    } finally {
      setLoading(false);
    }
  }, [gstin, onDistributorFound, onError]);

  const isValidFormat = gstin.length === 15;

  return (
    <View style={styles.container}>
      {/* GSTIN Input Row */}
      <View style={styles.inputRow}>
        <View style={styles.inputWrapper}>
          <MaterialIcons name="description" size={20} color={Colors.light.textMuted} style={styles.inputIcon} />
          <TextInput
            style={styles.input}
            value={gstin}
            onChangeText={handleGstinChange}
            placeholder="Enter 15-digit GSTIN"
            placeholderTextColor={Colors.light.placeholder}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={15}
            keyboardType="default"
            editable={!loading}
          />
          {gstin.length > 0 && !loading && (
            <Pressable onPress={() => { setGstin(''); setResult(null); setError(null); }} style={styles.clearButton}>
              <MaterialIcons name="cancel" size={20} color={Colors.light.iconMuted} />
            </Pressable>
          )}
        </View>
        <Pressable
          style={[
            styles.lookupButton,
            (!isValidFormat || loading) && styles.lookupButtonDisabled,
          ]}
          onPress={handleLookup}
          disabled={!isValidFormat || loading}
        >
          {loading ? (
            <ActivityIndicator color={Colors.light.primary} size="small" />
          ) : (
            <>
              <MaterialIcons name="search" size={16} color={Colors.light.primary} />
              <ThemedText style={styles.lookupButtonText}>Find</ThemedText>
            </>
          )}
        </Pressable>
      </View>

      {/* Character counter */}
      <ThemedText style={[styles.charCount, isValidFormat && styles.charCountValid]}>
        {gstin.length}/15
      </ThemedText>

      {/* Error Display */}
      {error && (
        <View style={styles.errorContainer}>
          <MaterialIcons name="error" size={16} color={Colors.light.danger} />
          <ThemedText style={styles.errorText}>{error}</ThemedText>
        </View>
      )}

      {/* Success Result Display */}
      {result && (
        <View style={styles.resultContainer}>
          <View style={styles.resultHeader}>
            <MaterialIcons name="check-circle" size={20} color={Colors.light.success} />
            <ThemedText style={styles.resultTitle}>GST Details</ThemedText>
          </View>
          
          <View style={styles.resultBody}>
            {/* Business Name */}
            <View style={styles.resultRow}>
              <MaterialIcons name="business" size={16} color={Colors.light.textMuted} />
              <View style={styles.resultInfo}>
                <ThemedText style={styles.resultLabel}>Business Name</ThemedText>
                <ThemedText style={styles.resultValue}>
                  {result.tradeName || result.legalName || 'N/A'}
                </ThemedText>
              </View>
            </View>

            {/* Legal Name (if different from trade name) */}
            {result.legalName && result.tradeName && result.legalName !== result.tradeName && (
              <View style={styles.resultRow}>
                <MaterialIcons name="person-outline" size={16} color={Colors.light.textMuted} />
                <View style={styles.resultInfo}>
                  <ThemedText style={styles.resultLabel}>Legal Name</ThemedText>
                  <ThemedText style={styles.resultValue}>{result.legalName}</ThemedText>
                </View>
              </View>
            )}

            {/* GSTIN */}
            <View style={styles.resultRow}>
              <MaterialIcons name="description" size={16} color={Colors.light.textMuted} />
              <View style={styles.resultInfo}>
                <ThemedText style={styles.resultLabel}>GSTIN</ThemedText>
                <ThemedText style={styles.resultValue}>{result.gstin}</ThemedText>
              </View>
            </View>

            {/* Status */}
            <View style={styles.resultRow}>
              <MaterialIcons name="verified-user" size={16} color={result.status === 'Active' ? Colors.light.success : Colors.light.danger} />
              <View style={styles.resultInfo}>
                <ThemedText style={styles.resultLabel}>Status</ThemedText>
                <ThemedText style={[
                  styles.resultValue,
                  { color: result.status === 'Active' ? Colors.light.success : Colors.light.danger }
                ]}>
                  {result.status || 'N/A'}
                </ThemedText>
              </View>
            </View>

            {/* Taxpayer Type */}
            {result.taxpayerType && (
              <View style={styles.resultRow}>
                <MaterialIcons name="work-outline" size={16} color={Colors.light.textMuted} />
                <View style={styles.resultInfo}>
                  <ThemedText style={styles.resultLabel}>Type</ThemedText>
                  <ThemedText style={styles.resultValue}>{result.taxpayerType}</ThemedText>
                </View>
              </View>
            )}

            {/* Address */}
            {result.address?.full && (
              <View style={styles.resultRow}>
                <MaterialIcons name="location-on" size={16} color={Colors.light.textMuted} />
                <View style={styles.resultInfo}>
                  <ThemedText style={styles.resultLabel}>Address</ThemedText>
                  <ThemedText style={styles.resultValue}>{result.address.full}</ThemedText>
                </View>
              </View>
            )}

            {/* Registration Date */}
            {result.registrationDate && (
              <View style={styles.resultRow}>
                <MaterialIcons name="event" size={16} color={Colors.light.textMuted} />
                <View style={styles.resultInfo}>
                  <ThemedText style={styles.resultLabel}>Registered</ThemedText>
                  <ThemedText style={styles.resultValue}>{result.registrationDate}</ThemedText>
                </View>
              </View>
            )}
          </View>

          <View style={styles.resultFooter}>
            <MaterialIcons name="info-outline" size={16} color={Colors.light.primary} />
            <ThemedText style={styles.footerText}>
              Bill me yahi distributor jayega
            </ThemedText>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = themedStyles(() => ({
  container: {
    marginTop: 4,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  inputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.lightGray,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
  },
  inputIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
    paddingVertical: 12,
    fontFamily: 'monospace',
  },
  clearButton: {
    padding: 4,
  },
  lookupButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.primary,
    borderRadius: Radius.sm,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 6,
    minWidth: 80,
  },
  lookupButtonDisabled: { opacity: 0.4 },
  lookupButtonText: {
    color: Colors.light.primary,
    fontSize: FontSize.body,
    fontWeight: '700',
  },
  charCount: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.textMuted,
    textAlign: 'right',
    marginTop: 4,
  },
  charCountValid: {
    color: Colors.light.success,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.light.dangerLight,
    borderWidth: 1,
    borderColor: Colors.light.dangerBorder,
    borderRadius: Radius.md,
    padding: 10,
    marginTop: 8,
  },
  errorText: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.danger,
    flex: 1,
  },
  resultContainer: {
    backgroundColor: Colors.light.successLight,
    borderWidth: 1,
    borderColor: Colors.light.successBorder,
    borderRadius: Radius.md,
    marginTop: 10,
    overflow: 'hidden',
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.light.successLight,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  resultTitle: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.success,
  },
  resultBody: {
    padding: 12,
    gap: 10,
  },
  resultRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  resultInfo: {
    flex: 1,
  },
  resultLabel: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.textMuted,
    marginBottom: 1,
  },
  resultValue: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  resultFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.light.primaryLight,
    borderTopWidth: 1,
    borderTopColor: Colors.light.successBorder,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  footerText: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.primary,
    flex: 1,
  },
}));
