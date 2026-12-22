import {
    StyleSheet,
    TextInput,
    View,
    Text,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Colors, FontSize, Radius } from '@/constants/theme';

export default function EditableField({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  numberOfLines = 1,
  keyboardType = 'default',
  small = false,
  uncertain = false,  // flag: AI wasn't confident about this field
}) {
  return (
    <View style={styles.container}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, small && styles.labelSmall]}>
          {label}
        </Text>
        {uncertain && (
          <MaterialIcons name="error" size={16} color={Colors.light.warning} style={styles.uncertainIcon} />
        )}
      </View>
      <TextInput
        style={[
          styles.input,
          multiline && styles.multilineInput,
          small && styles.inputSmall,
          uncertain && styles.inputUncertain,
        ]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Colors.light.border}
        multiline={multiline}
        numberOfLines={numberOfLines}
        keyboardType={keyboardType}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  label: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  labelSmall: {
    fontSize: FontSize.body,
    fontWeight: '500',
  },
  uncertainIcon: {
    marginTop: 1,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: FontSize.body,
    color: Colors.light.text,
  },
  inputSmall: {
    paddingVertical: 8,
    fontSize: FontSize.body,
  },
  multilineInput: {
    textAlignVertical: 'top',
    minHeight: 80,
  },
  inputUncertain: {
    borderColor: Colors.light.warning,
    borderWidth: 2,
    backgroundColor: Colors.light.warningLight,
  },
});
