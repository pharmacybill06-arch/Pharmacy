import React, { useCallback } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Platform, ActivityIndicator } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import ScreenTransition from '@/components/ui/ScreenTransition';
import { billApi, ledgerApi, expiryApi } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { buildReturnParams } from '@/components/expiry/ExpiryActionPanel';
import { Colors } from '@/constants/theme';
import { getExpiryColors, NO_DATE_LABEL } from '@/utils/expiryStatus';

// Setu brand
const TEAL = Colors.light.primary;
const AMBER = Colors.light.accent;
const AMBER_DARK = '#9A5B05';
const AMBER_TINT = Colors.light.accentLight;
const RED = '#C2410C';

const NEEDS_ATTENTION_LIMIT = 5;

/** The four things a pharmacist does every day. Everything else lives under More. */
const MAIN_TILES = [
  { key: 'scan', title: 'Scan Bill', icon: 'document-scanner', to: '/explore' },
  { key: 'sell', title: 'Quick Sell', icon: 'point-of-sale', to: '/sales?view=sell' },
  { key: 'products', title: 'Products', icon: 'inventory-2', to: '/products' },
  { key: 'distributors', title: 'Distributors', icon: 'business', to: '/distributors' },
];

const MORE_TILES = [
  { key: 'khata', title: 'Khata', icon: 'account-balance-wallet', to: '/ledger' },
  { key: 'upi', title: 'UPI', icon: 'payment', to: '/payments' },
  { key: 'refills', title: 'Refills', icon: 'medical-services', to: '/patients' },
  { key: 'export', title: 'Export', icon: 'file-download', to: '/exports' },
  { key: 'sales', title: 'Daily Sales', icon: 'receipt-long', to: '/sales' },
  { key: 'returns', title: 'Returns', icon: 'assignment-return', to: '/purchase-returns' },
  { key: 'expiry-report', title: 'Expiry Report', icon: 'event-note', to: '/expiry-report' },
];

function rupees(n) {
  return `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
}

function urgency(days) {
  const colors = getExpiryColors(days);
  if (days == null) return { ...colors, label: NO_DATE_LABEL };
  // The server never sends expired batches here
  return { ...colors, label: days <= 0 ? 'Expires today' : `${days}d left` };
}

const AttentionRow = React.memo(({ item, onPress, onReturn }) => {
  const u = urgency(item.daysUntilExpiry);
  const qty = item.remainingQty != null ? item.remainingQty : item.quantity;
  return (
    <Pressable style={({ pressed }) => [styles.attnRow, pressed && styles.pressed]} onPress={onPress}>
      <View style={[styles.attnBar, { backgroundColor: u.accent }]} />
      <View style={styles.attnMain}>
        <ThemedText style={styles.attnName} numberOfLines={1}>{item.name || 'Unnamed item'}</ThemedText>
        <ThemedText style={styles.attnMeta} numberOfLines={1}>
          Exp {item.expiryDate} · Qty {qty ?? '—'}{item.distributor ? ` · ${item.distributor}` : ''}
        </ThemedText>
      </View>
      <View style={styles.attnRight}>
        <View style={[styles.attnPill, { backgroundColor: u.bg }]}>
          <ThemedText style={[styles.attnPillText, { color: u.text }]}>{u.label}</ThemedText>
        </View>
        <Pressable style={styles.returnBtn} onPress={onReturn} hitSlop={6}>
          <MaterialIcons name="assignment-return" size={14} color={TEAL} />
          <ThemedText style={styles.returnBtnText}>Return</ThemedText>
        </Pressable>
      </View>
    </Pressable>
  );
});
AttentionRow.displayName = 'AttentionRow';

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id;
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  // Batches expiring within 90 days (server already sorts soonest first and drops expired/actioned ones)
  const expiryQuery = useQuery({
    queryKey: queryKeys.expiryWindow(userId),
    queryFn: () => expiryApi.getWindow(userId, 90),
    enabled: !!userId,
  });
  const overdueQuery = useQuery({
    queryKey: queryKeys.overdueAlert(userId),
    queryFn: () => ledgerApi.getOverdueAlert(userId),
    enabled: !!userId,
  });
  // "X bills me details baaki" — bills missing invoice number/date
  const needsDetailsQuery = useQuery({
    queryKey: queryKeys.needsDetails(userId),
    queryFn: async () => (await billApi.getBillsNeedingDetails(userId)).bills || [],
    enabled: !!userId,
  });

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      queryClient.invalidateQueries({ queryKey: queryKeys.expiryWindow(userId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.overdueAlert(userId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.needsDetails(userId) });
    }, [userId, queryClient])
  );

  const expiryItems = expiryQuery.data?.items || [];
  // Counts only: no ₹ for expiry. Bill rate data is not reliable enough to show an amount.
  const expiringIn30 = expiryItems.filter((i) => i.daysUntilExpiry <= 30).length;
  const topItems = expiryItems.slice(0, NEEDS_ATTENTION_LIMIT);
  const overdue = overdueQuery.data || {};
  const needsDetailsCount = Array.isArray(needsDetailsQuery.data) ? needsDetailsQuery.data.length : 0;

  const go = useCallback((to) => router.push(to), [router]);
  const openExpiry = useCallback(() => router.push('/expiry'), [router]);
  const openReturn = useCallback(
    (item) => router.push({ pathname: '/purchase-returns', params: buildReturnParams(item) }),
    [router]
  );

  const expiryLoading = expiryQuery.isPending && !expiryQuery.data;
  const overdueLoading = overdueQuery.isPending && !overdueQuery.data;

  return (
    <ScreenTransition key="home" direction={null}>
      <View style={styles.root}>
        {/* Header — teal reaches under the status bar */}
        <View style={[styles.appBar, { paddingTop: insets.top + 12 }]}>
          <View style={styles.logoBadge}>
            <MaterialIcons name="local-pharmacy" size={22} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.appBarTitle}>Setu</ThemedText>
            <ThemedText style={styles.appBarSubtitle} numberOfLines={1}>
              {user?.shopName || 'Pharmacy'}
            </ThemedText>
          </View>
          <Pressable style={styles.profileAvatar} onPress={() => go('/profile')} hitSlop={6}>
            <ThemedText style={styles.profileAvatarText}>
              {(user?.name || user?.phone || 'U').charAt(0).toUpperCase()}
            </ThemedText>
          </Pressable>
        </View>

        <SafeAreaView style={styles.body} edges={['bottom']}>
          <ScrollView
            contentContainerStyle={[styles.scrollContent, { paddingBottom: 24 + insets.bottom }]}
            showsVerticalScrollIndicator={false}
          >
            {/* Alert card: batches expiring in 90 days (count) + money owed past due (from the ledger) */}
            <View style={styles.alertCard}>
              <Pressable style={({ pressed }) => [styles.alertRow, pressed && styles.pressed]} onPress={openExpiry}>
                <View style={[styles.alertIcon, { backgroundColor: AMBER_TINT }]}>
                  <MaterialIcons name="event-busy" size={22} color={AMBER} />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.alertAmount}>
                    {expiryLoading ? '—' : `${expiryItems.length} batch`}
                  </ThemedText>
                  <ThemedText style={styles.alertLabel}>
                    {expiryLoading
                      ? 'Expiry check ho raha hai…'
                      : `90 din mein expire · ${expiringIn30} agle 30 din mein`}
                  </ThemedText>
                </View>
                <MaterialIcons name="chevron-right" size={20} color={Colors.light.iconMuted} />
              </Pressable>
              <View style={styles.alertDivider} />
              <Pressable style={({ pressed }) => [styles.alertRow, pressed && styles.pressed]} onPress={() => go('/ledger')}>
                <View style={[styles.alertIcon, { backgroundColor: '#FFF1EB' }]}>
                  <MaterialIcons name="account-balance-wallet" size={22} color={RED} />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={[styles.alertAmount, (overdue.totalOverdue || 0) > 0 && { color: RED }]}>
                    {overdueLoading ? '—' : rupees(overdue.totalOverdue)}
                  </ThemedText>
                  <ThemedText style={styles.alertLabel} numberOfLines={1}>
                    {overdueLoading
                      ? 'Khata check ho raha hai…'
                      : `distributors ka overdue${overdue.distributorsWithOverdue ? ` (${overdue.distributorsWithOverdue})` : ''}`}
                  </ThemedText>
                  {!overdueLoading && overdue.totalOutstanding > 0 && (
                    <ThemedText style={styles.alertSub}>Kul baaki {rupees(overdue.totalOutstanding)}</ThemedText>
                  )}
                </View>
                <MaterialIcons name="chevron-right" size={20} color={Colors.light.iconMuted} />
              </Pressable>
            </View>

            {/* Bills missing invoice number/date — tap to fill them all in one place */}
            {needsDetailsCount > 0 && (
              <Pressable
                style={({ pressed }) => [styles.needsDetailsCard, pressed && styles.pressed]}
                onPress={() => go('/needs-details')}
              >
                <MaterialIcons name="edit-note" size={20} color={AMBER_DARK} />
                <ThemedText style={styles.needsDetailsText}>
                  {needsDetailsCount} bill{needsDetailsCount !== 1 ? 's' : ''} me details baaki
                </ThemedText>
                <MaterialIcons name="chevron-right" size={20} color={AMBER_DARK} />
              </Pressable>
            )}

            {/* Main tiles — 2x2 so no name gets cut */}
            <View style={styles.tileGrid}>
              {MAIN_TILES.map((t) => (
                <Pressable
                  key={t.key}
                  style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
                  onPress={() => go(t.to)}
                >
                  <View style={styles.tileIcon}>
                    <MaterialIcons name={t.icon} size={24} color="#FFFFFF" />
                  </View>
                  <ThemedText style={styles.tileTitle} numberOfLines={1}>{t.title}</ThemedText>
                </Pressable>
              ))}
            </View>

            {/* Needs Attention — top 5 batches expiring within 90 days, soonest first */}
            <View style={styles.sectionHeader}>
              <ThemedText style={styles.sectionTitle}>Needs Attention</ThemedText>
              {expiryItems.length > 0 && (
                <Pressable onPress={openExpiry} hitSlop={8}>
                  <ThemedText style={styles.viewAll}>View all ({expiryItems.length})</ThemedText>
                </Pressable>
              )}
            </View>
            {expiryLoading ? (
              <View style={styles.stateBox}>
                <ActivityIndicator color={TEAL} />
              </View>
            ) : expiryQuery.error && !expiryQuery.data ? (
              <View style={styles.stateBox}>
                <ThemedText style={styles.stateText}>{expiryQuery.error.message}</ThemedText>
                <Pressable style={styles.retryBtn} onPress={() => expiryQuery.refetch()}>
                  <ThemedText style={styles.retryBtnText}>Retry</ThemedText>
                </Pressable>
              </View>
            ) : topItems.length === 0 ? (
              <View style={styles.stateBox}>
                <MaterialIcons name="verified" size={32} color={TEAL} />
                <ThemedText style={styles.stateText}>90 din mein kuch expire nahi ho raha.</ThemedText>
              </View>
            ) : (
              <View style={styles.attnList}>
                {topItems.map((item) => (
                  <AttentionRow
                    key={item.id}
                    item={item}
                    onPress={openExpiry}
                    onReturn={() => openReturn(item)}
                  />
                ))}
              </View>
            )}

            {/* More */}
            <ThemedText style={[styles.sectionTitle, { marginTop: 24, marginBottom: 12 }]}>More</ThemedText>
            <View style={styles.moreGrid}>
              {MORE_TILES.map((t) => (
                <Pressable
                  key={t.key}
                  style={({ pressed }) => [styles.moreTile, pressed && styles.tilePressed]}
                  onPress={() => go(t.to)}
                >
                  <MaterialIcons name={t.icon} size={22} color={TEAL} />
                  <ThemedText style={styles.moreTitle} numberOfLines={1}>{t.title}</ThemedText>
                </Pressable>
              ))}
            </View>
          </ScrollView>
        </SafeAreaView>
      </View>
    </ScreenTransition>
  );
}

const cardShadow = Platform.select({
  ios: { shadowColor: '#0F172A', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8 },
  android: { elevation: 1 },
  default: {},
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F6F8F7' },
  body: { flex: 1 },
  pressed: { opacity: 0.8 },

  // Header
  appBar: {
    backgroundColor: TEAL,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  logoBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  appBarTitle: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.3 },
  appBarSubtitle: { fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.8)' },
  profileAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: AMBER,
  },
  profileAvatarText: { fontSize: 16, fontWeight: '800', color: TEAL },

  scrollContent: { paddingHorizontal: 16, paddingTop: 16 },

  // Alert card
  alertCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#F3DDB8',
    borderLeftWidth: 4,
    borderLeftColor: AMBER,
    marginBottom: 12,
    ...cardShadow,
  },
  alertRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  alertIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  alertAmount: { fontSize: 20, fontWeight: '800', color: '#0F172A', letterSpacing: -0.3 },
  alertLabel: { fontSize: 12, fontWeight: '500', color: '#64748B', marginTop: 1 },
  alertSub: { fontSize: 11, fontWeight: '600', color: Colors.light.textMuted, marginTop: 2 },
  alertDivider: { height: 1, backgroundColor: '#F1F5F9', marginHorizontal: 14 },

  needsDetailsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: AMBER_TINT,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
  },
  needsDetailsText: { flex: 1, fontSize: 13, fontWeight: '700', color: AMBER_DARK },

  // Main tiles
  tileGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12, marginTop: 4 },
  tile: {
    width: '48.5%',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingVertical: 16,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#E6EEEB',
    ...cardShadow,
  },
  tilePressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  tileIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: TEAL,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A', textAlign: 'center' },

  // Needs Attention
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: '#0F172A', letterSpacing: -0.3 },
  viewAll: { fontSize: 13, fontWeight: '700', color: TEAL },
  attnList: { gap: 10 },
  attnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 12,
    paddingRight: 12,
    borderWidth: 1,
    borderColor: '#EEF2F1',
    overflow: 'hidden',
    ...cardShadow,
  },
  attnBar: { width: 4, alignSelf: 'stretch', marginRight: 12 },
  attnMain: { flex: 1, gap: 2 },
  attnName: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  attnMeta: { fontSize: 12, color: '#64748B' },
  attnValue: { fontSize: 12, fontWeight: '700', color: AMBER_DARK },
  attnRight: { alignItems: 'flex-end', gap: 8, marginLeft: 8 },
  attnPill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  attnPillText: { fontSize: 11, fontWeight: '800' },
  returnBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  returnBtnText: { fontSize: 11, fontWeight: '700', color: TEAL },
  stateBox: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 24,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EEF2F1',
  },
  stateText: { fontSize: 13, color: '#64748B', textAlign: 'center', paddingHorizontal: 16 },
  retryBtn: { backgroundColor: TEAL, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 8 },
  retryBtnText: { color: '#FFFFFF', fontWeight: '700' },

  // More
  moreGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  moreTile: {
    width: '31.5%',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#EEF2F1',
  },
  moreTitle: { fontSize: 12, fontWeight: '700', color: '#334155' },
});
