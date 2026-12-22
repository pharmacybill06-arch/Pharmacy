import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ThemedView } from '@/components/themed-view';
import AppBar from '@/components/ui/AppBar';
import ExpiryActionPanel from '@/components/expiry/ExpiryActionPanel';
import { useAuth } from '@/contexts/AuthContext';
import { Colors } from '@/constants/theme';

/**
 * "View all" from the home screen's Needs Attention list: every batch expiring
 * within 90 days, with qty entry and Sold / Return / Write-off actions.
 */
export default function ExpiryScreen() {
  const router = useRouter();
  const { user } = useAuth();

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <AppBar
          title="Needs Attention"
          onBack={() => router.back()}
          rightIcon="description"
          onRightPress={() => router.push('/expiry-report')}
        />
        <ScrollView contentContainerStyle={styles.content}>
          <ExpiryActionPanel
            userId={user?.id}
            initialShowAll
            onScanPress={() => router.dismissTo('/explore')}
          />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  content: { padding: 16, paddingBottom: 24 },
});
