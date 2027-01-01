import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ThemedText } from '@/components/themed-text';
import AppBar from '@/components/ui/AppBar';
import { APP_NAME } from '@/constants/brand';
import { Colors, FontSize, Radius, Spacing, themedStyles } from '@/constants/theme';

const GROUPS = [
  {
    title: 'Money',
    items: [
      { title: 'Khata', icon: 'account-balance-wallet', to: '/ledger' },
      { title: 'UPI', icon: 'payment', to: '/payments' },
      { title: 'Daily Sales', icon: 'receipt-long', to: '/sales' },
    ],
  },
  {
    title: 'Stock',
    items: [
      { title: 'Distributors', icon: 'business', to: '/distributors' },
      { title: 'Returns', icon: 'assignment-return', to: '/purchase-returns' },
      { title: 'Expiry Report', icon: 'event-note', to: '/expiry-report' },
      { title: 'Bill Price Report', icon: 'fact-check', to: '/price-report' },
    ],
  },
  {
    title: 'Other',
    items: [
      { title: 'Pharmacy Branding', icon: 'storefront', to: '/branding' },
      { title: 'Refills', icon: 'medical-services', to: '/patients' },
      { title: 'Export', icon: 'file-download', to: '/exports' },
      { title: 'Profile', icon: 'person', to: '/profile' },
    ],
  },
];

/** Everything that is not in the bottom bar or on Home. */
export default function MoreScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <AppBar title="More" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {GROUPS.map((group) => (
          <View key={group.title}>
            <ThemedText style={styles.groupTitle}>{group.title}</ThemedText>
            <View style={styles.card}>
              {group.items.map((item, index) => (
                <Pressable
                  key={item.title}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.row, index > 0 && styles.rowDivider, pressed && styles.rowPressed]}
                  onPress={() => router.push(item.to)}
                >
                  <MaterialIcons name={item.icon} size={24} color={Colors.light.primary} />
                  <ThemedText style={styles.rowTitle}>{item.title}</ThemedText>
                  <MaterialIcons name="chevron-right" size={24} color={Colors.light.iconMuted} />
                </Pressable>
              ))}
            </View>
          </View>
        ))}
        <ThemedText style={styles.poweredBy}>Powered by {APP_NAME}</ThemedText>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  content: { padding: Spacing.lg, gap: Spacing.lg },
  groupTitle: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
    marginBottom: Spacing.sm,
  },
  card: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    minHeight: 52,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: Colors.light.lightGray },
  rowPressed: { backgroundColor: Colors.light.primaryLight },
  poweredBy: { fontSize: FontSize.small, color: Colors.light.textMuted, textAlign: 'center' },
  rowTitle: { flex: 1, fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text },
}));
