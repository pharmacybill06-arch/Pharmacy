import React from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';
import { Colors, FontSize, Radius } from '@/constants/theme';

/** Blocks the screen while something is being saved, scanned or uploaded. */
export default function LoadingOverlay({ visible, message = 'Loading...', submessage }) {
  if (!visible) return null;

  return (
    <Modal transparent visible animationType="fade">
      <View style={styles.overlay}>
        <View style={styles.content}>
          <ActivityIndicator size="large" color={Colors.light.primary} />
          <Text style={styles.message}>{message}</Text>
          {submessage && <Text style={styles.submessage}>{submessage}</Text>}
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
  content: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 24,
    gap: 12,
    alignItems: 'center',
    minWidth: 240,
    maxWidth: 320,
  },
  message: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, textAlign: 'center' },
  submessage: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center' },
});
