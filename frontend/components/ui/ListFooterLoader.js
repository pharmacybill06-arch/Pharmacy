import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Colors } from '@/constants/theme';

/**
 * Small spinner at the end of an infinitely-scrolling list. Replaces the old
 * "Load More" buttons: those sat at the very bottom of the screen, where on
 * 3-button Android phones a tap could land on the system Back button instead.
 */
export default function ListFooterLoader({ loading }) {
  if (!loading) return <View style={styles.spacer} />;
  return (
    <View style={styles.loader}>
      <ActivityIndicator size="small" color={Colors.light.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  loader: { paddingVertical: 16, alignItems: 'center', justifyContent: 'center' },
  spacer: { height: 16 },
});
