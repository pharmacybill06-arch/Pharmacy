import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  Modal,
  Pressable,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Colors, FontSize, Radius } from '@/constants/theme';

/**
 * ConfirmDialog Component
 * 
 * @param {boolean} visible - Whether the dialog is visible
 * @param {string} title - The dialog title
 * @param {string} message - The dialog message
 * @param {string} type - 'warning' | 'danger' | 'info' | 'success'
 * @param {string} confirmText - Text for confirm button
 * @param {string} cancelText - Text for cancel button
 * @param {function} onConfirm - Callback for confirm action
 * @param {function} onCancel - Callback for cancel action
 */
export default function ConfirmDialog({
  visible,
  title,
  message,
  type = 'warning',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  onConfirm,
  onCancel,
}) {
  const getTypeConfig = () => {
    switch (type) {
      case 'danger':
        return {
          icon: 'delete-outline',
          iconBg: Colors.light.dangerLight,
          iconColor: Colors.light.danger,
          confirmBg: Colors.light.danger,
          confirmTextColor: Colors.light.white,
        };
      case 'warning':
        return {
          icon: 'warning-amber',
          iconBg: Colors.light.warningLight,
          iconColor: Colors.light.warning,
          confirmBg: Colors.light.primary,
          confirmTextColor: Colors.light.white,
        };
      case 'success':
        return {
          icon: 'check-circle-outline',
          iconBg: Colors.light.successLight,
          iconColor: Colors.light.success,
          confirmBg: Colors.light.primary,
          confirmTextColor: Colors.light.white,
        };
      case 'info':
      default:
        return {
          icon: 'info-outline',
          iconBg: Colors.light.primaryLight,
          iconColor: Colors.light.primary,
          confirmBg: Colors.light.primary,
          confirmTextColor: Colors.light.white,
        };
    }
  };

  if (!visible) return null;

  const config = getTypeConfig();

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={styles.dialog}>
          <View style={[styles.iconContainer, { backgroundColor: config.iconBg }]}>
            <MaterialIcons name={config.icon} size={24} color={config.iconColor} />
          </View>

          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>

          <View style={styles.buttons}>
            <Pressable
              style={({ pressed }) => [
                styles.button,
                styles.cancelButton,
                pressed && styles.buttonPressed,
              ]}
              onPress={onCancel}
            >
              <Text style={styles.cancelButtonText}>{cancelText}</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.button,
                styles.confirmButton,
                { backgroundColor: config.confirmBg },
                pressed && styles.buttonPressed,
              ]}
              onPress={onConfirm}
            >
              <Text style={[styles.confirmButtonText, { color: config.confirmTextColor }]}>
                {confirmText}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: Colors.light.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  dialog: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 24,
    alignItems: 'center',
    width: '100%',
    maxWidth: 340,
  },
  iconContainer: {
    width: 60,
    height: 60,
    borderRadius: Radius.sm,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: FontSize.heading,
    fontWeight: '800',
    color: Colors.light.text,
    textAlign: 'center',
    marginBottom: 8,
  },
  message: {
    fontSize: FontSize.body,
    fontWeight: '500',
    color: Colors.light.textMuted,
    textAlign: 'center',
    marginBottom: 24,
  },
  buttons: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  button: {
    flex: 1,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: {
    opacity: 0.8,
  },
  cancelButton: {
    backgroundColor: Colors.light.card,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
  },
  cancelButtonText: {
    fontSize: FontSize.heading,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  confirmButton: {
    backgroundColor: Colors.light.danger,
  },
  confirmButtonText: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.white,
    textAlign: 'center',
  },
});
