import React, { useState, useEffect } from 'react';
import { View, StyleSheet, TextInput } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Colors, FontSize, Radius } from '@/constants/theme';

/**
 * DateField Component
 * A date input field with calendar icon and date format validation
 */
export default function DateField({
  label,
  value,
  onChange,
  required = false,
  error = null,
  placeholder = 'DD-MM-YYYY',
}) {
  const [localValue, setLocalValue] = useState(value || '');

  // Sync with external value changes
  useEffect(() => {
    setLocalValue(value || '');
  }, [value]);

  // Format input as user types
  const handleTextChange = (text) => {
    // Remove non-numeric characters
    const cleaned = text.replace(/[^0-9]/g, '');
    
    let formatted = '';
    if (cleaned.length > 0) {
      formatted = cleaned.substring(0, 2);
      if (cleaned.length >= 3) {
        formatted += '-' + cleaned.substring(2, 4);
      }
      if (cleaned.length >= 5) {
        formatted += '-' + cleaned.substring(4, 8);
      }
    }
    
    setLocalValue(formatted);
    onChange(formatted);
  };

  return (
    <View style={styles.container}>
      <View style={styles.labelRow}>
        <ThemedText style={styles.label}>{label}</ThemedText>
        {required && <ThemedText style={styles.required}>*</ThemedText>}
      </View>
      
      <View style={[styles.inputContainer, error && styles.inputContainerError]}>
        <TextInput
          style={styles.input}
          value={localValue}
          onChangeText={handleTextChange}
          placeholder={placeholder}
          placeholderTextColor={Colors.light.placeholder}
          keyboardType="numeric"
          maxLength={10}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <MaterialIcons name="event" size={20} color={Colors.light.textMuted} style={styles.icon} />
      </View>

      {error && (
        <View style={styles.errorRow}>
          <MaterialIcons name="error" size={16} color={Colors.light.danger} />
          <ThemedText style={styles.errorText}>{error}</ThemedText>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  labelRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  label: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
    textTransform: 'uppercase',
  },
  required: {
    color: Colors.light.danger,
    marginLeft: 4,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    minHeight: 48,
  },
  inputContainerError: {
    borderColor: Colors.light.danger,
    backgroundColor: Colors.light.dangerLight,
  },
  input: {
    flex: 1,
    fontSize: FontSize.body,
    color: Colors.light.text,
    paddingVertical: 12,
    fontWeight: '500',
  },
  icon: {
    marginLeft: 8,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 4,
  },
  errorText: {
    fontSize: FontSize.small,
    color: Colors.light.danger,
  },
});
