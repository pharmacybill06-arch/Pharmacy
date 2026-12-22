import React from 'react';
import { TextInput, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Colors, FontSize, Radius } from '@/constants/theme';

/**
 * FormInput Component
 * Styled input field following design system
 */
export default function FormInput({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  multiline = false,
  numberOfLines = 1,
  editable = true,
  onFocus,
  onBlur,
  uncertain = false,
  // Validation message: red border + text under the field (e.g. a mandatory bill field)
  error = null,
  required = false,
}) {
  return (
    <View style={styles.container}>
      {label && (
        <View style={styles.labelRow}>
          <ThemedText style={[styles.label, error && styles.labelError]}>{label}{required ? ' *' : ''}</ThemedText>
          {uncertain && (
            <MaterialIcons name="error" size={16} color={Colors.light.warning} style={styles.uncertainIcon} />
          )}
        </View>
      )}
      <TextInput
        style={[
          styles.input,
          multiline && styles.multilineInput,
          !editable && styles.disabledInput,
          uncertain && styles.inputUncertain,
          error && styles.inputError,
        ]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Colors.light.placeholder}
        keyboardType={keyboardType}
        multiline={multiline}
        numberOfLines={numberOfLines}
        editable={editable}
        onFocus={onFocus}
        onBlur={onBlur}
      />
      {error ? <ThemedText style={styles.errorText}>{error}</ThemedText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 14,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 6,
  },
  label: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
    textTransform: 'uppercase',
  },
  uncertainIcon: {
    marginTop: 1,
  },
  input: {
    backgroundColor: Colors.light.surface,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: FontSize.body,
    fontWeight: '500',
    color: Colors.light.text,
  },
  multilineInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  disabledInput: {
    backgroundColor: Colors.light.surface,
    color: Colors.light.textMuted,
  },
  labelError: {
    color: Colors.light.danger,
  },
  inputError: {
    borderColor: Colors.light.danger,
    borderWidth: 2,
    backgroundColor: Colors.light.dangerLight,
  },
  errorText: {
    color: Colors.light.danger,
    fontSize: FontSize.small,
    fontWeight: '600',
    marginTop: 4,
  },
  inputUncertain: {
    borderColor: Colors.light.warning,
    borderWidth: 2,
    backgroundColor: Colors.light.warningLight,
  },
});
