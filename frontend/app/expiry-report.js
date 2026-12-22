import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, ActivityIndicator, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as FileSystem from 'expo-file-system/legacy';
import { ThemedText } from '@/components/themed-text';
import AppBar from '@/components/ui/AppBar';
import Toast from '@/components/ui/Toast';
import { useAuth } from '@/contexts/AuthContext';
import { monthlyReportApi } from '@/services/api';
import { Colors } from '@/constants/theme';
import { EXPIRY_COLORS } from '@/utils/expiryStatus';

/**
 * Monthly Expiry Report: made on the 1st (08:00 IST) for the previous month.
 * Counts, batches and qty only. No rupee figures (rate data is not reliable yet).
 * Excel is an optional download; the report itself lives here.
 */

const TEAL = Colors.light.primary;
const TEAL_TINT = Colors.light.primaryLight;
const AMBER_DARK = '#9A5B05';
const AMBER_TINT = Colors.light.accentLight;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortMonth(key) {
  const [y, m] = String(key).split('-');
  return `${MONTHS[Number(m) - 1] || m} ${y}`;
}
function ddmmyyyy(key) {
  if (!key) return '—';
  const [y, m, d] = String(key).split('-');
  return d ? `${d}-${m}-${y}` : key;
}
function qtyText(r) {
  if (r.qty == null) return `Qty nahi daali${r.billQty != null ? ` (bill ${r.billQty})` : ''}`;
  return `Qty ${r.qty}${r.unit ? ` ${r.unit}` : ''}`;
}

function ItemRow({ r, right }) {
  return (
    <View style={styles.itemRow}>
      <View style={{ flex: 1 }}>
        <ThemedText style={styles.itemName} numberOfLines={1}>{r.product || 'Unnamed item'}</ThemedText>
        <ThemedText style={styles.itemMeta} numberOfLines={1}>
          Batch {r.batch || '—'} · {qtyText(r)}{r.distributor ? ` · ${r.distributor}` : ''}
        </ThemedText>
      </View>
      {right ? <ThemedText style={styles.itemRight}>{right}</ThemedText> : null}
    </View>
  );
}

/** Accordion section: header with count, tap to see the full list. */
function Section({ title, count, tone = 'teal', note, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen && count > 0);
  const { text: color, bg } = EXPIRY_COLORS[tone]
    || (tone === 'amber' ? { text: AMBER_DARK, bg: AMBER_TINT } : { text: TEAL, bg: TEAL_TINT });
  return (
    <View style={styles.section}>
      <Pressable style={styles.sectionHead} onPress={() => count > 0 && setOpen((v) => !v)}>
        <View style={[styles.countPill, { backgroundColor: bg }]}>
          <ThemedText style={[styles.countPillText, { color }]}>{count}</ThemedText>
        </View>
        <View style={{ flex: 1 }}>
          <ThemedText style={styles.sectionTitle}>{title}</ThemedText>
          {note ? <ThemedText style={styles.sectionNote}>{note}</ThemedText> : null}
        </View>
        {count > 0 && <MaterialIcons name={open ? 'expand-less' : 'expand-more'} size={22} color="#64748B" />}
      </Pressable>
      {open && <View style={styles.sectionBody}>{children}</View>}
    </View>
  );
}

export default function ExpiryReportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const userId = user?.id;
  const params = useLocalSearchParams();

  const [months, setMonths] = useState(null);
  const [month, setMonth] = useState(params.month || null);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [toast, setToast] = useState({ visible: false, message: '', type: 'info', title: '' });

  useEffect(() => {
    if (!userId) return;
    monthlyReportApi
      .list(userId)
      .then((res) => {
        const list = res.reports || [];
        setMonths(list);
        setMonth((m) => m || list[0]?.month || null);
      })
      .catch((e) => {
        setMonths([]);
        setError(e.message);
      });
  }, [userId]);

  const load = useCallback(async () => {
    if (!userId || !month) return;
    setLoading(true);
    setError(null);
    try {
      const res = await monthlyReportApi.get(userId, month);
      setReport(res.report);
    } catch (e) {
      setReport(null);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [userId, month]);

  useEffect(() => {
    load();
  }, [load]);

  const downloadExcel = useCallback(async () => {
    if (!userId || !month) return;
    setDownloading(true);
    try {
      const { base64, fileName, mimeType } = await monthlyReportApi.downloadExcel(userId, month);
      const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(fileUri, base64, { encoding: FileSystem.EncodingType.Base64 });
      let Sharing;
      try {
        Sharing = await import('expo-sharing');
      } catch {
        setToast({ visible: true, message: `Saved ${fileName}, sharing is not in this build.`, type: 'warning', title: 'Saved' });
        return;
      }
      if (!(await Sharing.isAvailableAsync())) {
        setToast({ visible: true, message: `Saved ${fileName}, sharing not available.`, type: 'warning', title: 'Saved' });
        return;
      }
      await Sharing.shareAsync(fileUri, { mimeType, dialogTitle: fileName, UTI: 'org.openxmlformats.spreadsheetml.sheet' });
    } catch (e) {
      setToast({ visible: true, message: e.message || 'Download failed', type: 'error', title: 'Excel' });
    } finally {
      setDownloading(false);
    }
  }, [userId, month]);

  const s = report?.summary;
  const soon = report?.expiringSoon;
  const acts = report?.actionsLastMonth;

  return (
    <View style={styles.root}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <AppBar title="Expiry Report" onBack={() => router.back()} />

        {months && months.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.monthBar}>
            {months.map((m) => (
              <Pressable
                key={m.month}
                style={[styles.monthChip, m.month === month && styles.monthChipActive]}
                onPress={() => setMonth(m.month)}
              >
                <ThemedText style={[styles.monthChipText, m.month === month && styles.monthChipTextActive]}>
                  {shortMonth(m.month)}
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>
        )}

        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}>
          {months === null || loading ? (
            <View style={styles.stateBox}>
              <ActivityIndicator color={TEAL} />
            </View>
          ) : months.length === 0 && !error ? (
            <View style={styles.stateBox}>
              <MaterialIcons name="event-note" size={36} color={TEAL} />
              <ThemedText style={styles.stateTitle}>Abhi koi report nahi bani</ThemedText>
              <ThemedText style={styles.stateText}>
                Har mahine 1 tareekh subah 8 baje pichhle mahine ki expiry report yahan aayegi.
              </ThemedText>
            </View>
          ) : error && !report ? (
            <View style={styles.stateBox}>
              <ThemedText style={styles.stateText}>{error}</ThemedText>
              <Pressable style={styles.retryBtn} onPress={load}>
                <ThemedText style={styles.retryBtnText}>Retry</ThemedText>
              </Pressable>
            </View>
          ) : report ? (
            <>
              <View style={styles.headRow}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.title}>{report.monthLabel}</ThemedText>
                  <ThemedText style={styles.subtitle}>Bani {ddmmyyyy(report.asOf)} ko · aage ki ginti us din se</ThemedText>
                </View>
                <Pressable style={styles.excelBtn} onPress={downloadExcel} disabled={downloading} hitSlop={6}>
                  {downloading ? (
                    <ActivityIndicator size="small" color={TEAL} />
                  ) : (
                    <MaterialIcons name="file-download" size={16} color={TEAL} />
                  )}
                  <ThemedText style={styles.excelBtnText}>Excel</ThemedText>
                </Pressable>
              </View>

              {/* Headline numbers */}
              <View style={styles.tiles}>
                <View style={[styles.tile, { backgroundColor: EXPIRY_COLORS.expired.bg }]}>
                  <ThemedText style={[styles.tileNum, { color: EXPIRY_COLORS.expired.text }]}>{s.expiredCount}</ThemedText>
                  <ThemedText style={[styles.tileLabel, { color: EXPIRY_COLORS.expired.text }]}>Pichhle mahine expire hue</ThemedText>
                </View>
                <View style={[styles.tile, { backgroundColor: EXPIRY_COLORS.within30.bg }]}>
                  <ThemedText style={[styles.tileNum, { color: EXPIRY_COLORS.within30.text }]}>{s.expiringIn30}</ThemedText>
                  <ThemedText style={styles.tileLabel}>Agle 30 din mein</ThemedText>
                </View>
              </View>
              <View style={styles.tiles}>
                <View style={styles.tileSmall}>
                  <ThemedText style={[styles.tileSmallNum, { color: EXPIRY_COLORS.within90.accent }]}>{s.expiringIn31to60}</ThemedText>
                  <ThemedText style={styles.tileLabel}>31-60 din</ThemedText>
                </View>
                <View style={styles.tileSmall}>
                  <ThemedText style={[styles.tileSmallNum, { color: EXPIRY_COLORS.within90.accent }]}>{s.expiringIn61to90}</ThemedText>
                  <ThemedText style={styles.tileLabel}>61-90 din</ThemedText>
                </View>
                <View style={styles.tileSmall}>
                  <ThemedText style={styles.tileSmallNum}>{s.qtyMissingCount}</ThemedText>
                  <ThemedText style={styles.tileLabel}>Qty nahi daali</ThemedText>
                </View>
              </View>

              <ThemedText style={styles.groupTitle}>Pichhle mahine ({report.monthLabel})</ThemedText>
              <Section
                title="Expire hue"
                count={s.expiredCount}
                tone="expired"
                note={s.expiredQtyUnknown ? `${s.expiredQtyUnknown} ki qty nahi daali thi` : null}
                defaultOpen
              >
                {report.expiredLastMonth.map((r) => (
                  <ItemRow key={r.billItemId} r={r} right={ddmmyyyy(r.expiry)} />
                ))}
              </Section>
              <Section title="Sold" count={s.soldCount}>
                {acts.sold.map((r) => <ItemRow key={`s${r.billItemId}`} r={r} right={ddmmyyyy(r.actionDate)} />)}
              </Section>
              <Section title="Returned (Purchase Return)" count={s.returnedCount}>
                {acts.returned.map((r, i) => (
                  <ItemRow key={`r${i}`} r={r} right={r.returnNumber || ddmmyyyy(r.actionDate)} />
                ))}
              </Section>
              <Section title="Written off" count={s.writtenOffCount}>
                {acts.writtenOff.map((r) => <ItemRow key={`w${r.billItemId}`} r={r} right={ddmmyyyy(r.actionDate)} />)}
              </Section>

              <ThemedText style={styles.groupTitle}>Aage expire hone wale</ThemedText>
              <Section title="0-30 din" count={soon.d0_30.length} tone="within30" defaultOpen>
                {soon.d0_30.map((r) => <ItemRow key={r.billItemId} r={r} right={`${r.daysLeft}d`} />)}
              </Section>
              <Section title="31-60 din" count={soon.d31_60.length} tone="within90">
                {soon.d31_60.map((r) => <ItemRow key={r.billItemId} r={r} right={`${r.daysLeft}d`} />)}
              </Section>
              <Section title="61-90 din" count={soon.d61_90.length} tone="within90">
                {soon.d61_90.map((r) => <ItemRow key={r.billItemId} r={r} right={`${r.daysLeft}d`} />)}
              </Section>

              <ThemedText style={styles.groupTitle}>Qty nahi daali</ThemedText>
              <Section
                title="90 din wale batches jinki qty nahi daali"
                count={s.qtyMissingCount}
                tone="amber"
                note={s.qtyMissingCount ? 'Needs Attention screen par qty daalo, tabhi agli report sahi banegi' : null}
              >
                {report.qtyMissing.map((r) => <ItemRow key={`q${r.billItemId}`} r={r} right={ddmmyyyy(r.expiry)} />)}
                <Pressable style={styles.linkBtn} onPress={() => router.push('/expiry')}>
                  <ThemedText style={styles.linkBtnText}>Qty daalo</ThemedText>
                  <MaterialIcons name="chevron-right" size={18} color={TEAL} />
                </Pressable>
              </Section>
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        title={toast.title}
        onHide={() => setToast((t) => ({ ...t, visible: false }))}
      />
    </View>
  );
}

const cardShadow = Platform.select({
  ios: { shadowColor: '#0F172A', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8 },
  android: { elevation: 1 },
  default: {},
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F6F8F7' },
  content: { padding: 16 },
  monthBar: { paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  monthChip: { borderRadius: 16, borderWidth: 1, borderColor: '#D5E6E0', paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#FFFFFF' },
  monthChipActive: { backgroundColor: TEAL, borderColor: TEAL },
  monthChipText: { fontSize: 13, fontWeight: '700', color: TEAL },
  monthChipTextActive: { color: '#FFFFFF' },

  headRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 12 },
  title: { fontSize: 20, fontWeight: '800', color: '#0F172A' },
  subtitle: { fontSize: 12, color: '#64748B', marginTop: 2 },
  excelBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: Colors.light.primaryBorder,
    borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#FFFFFF',
  },
  excelBtnText: { fontSize: 12, fontWeight: '700', color: TEAL },

  tiles: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  tile: { flex: 1, borderRadius: 16, padding: 14 },
  tileNum: { fontSize: 28, fontWeight: '800' },
  tileLabel: { fontSize: 12, fontWeight: '600', color: '#475569', marginTop: 2 },
  tileSmall: { flex: 1, borderRadius: 14, padding: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#EEF2F1' },
  tileSmallNum: { fontSize: 20, fontWeight: '800', color: '#0F172A' },

  groupTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginTop: 16, marginBottom: 8 },
  section: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#EEF2F1', marginBottom: 8, ...cardShadow },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  countPill: { minWidth: 36, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, alignItems: 'center' },
  countPillText: { fontSize: 15, fontWeight: '800' },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  sectionNote: { fontSize: 11, color: '#64748B', marginTop: 1 },
  sectionBody: { borderTopWidth: 1, borderTopColor: '#F1F5F9', paddingHorizontal: 12 },
  itemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F8FAFC', gap: 8 },
  itemName: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  itemMeta: { fontSize: 11, color: '#64748B', marginTop: 1 },
  itemRight: { fontSize: 12, fontWeight: '700', color: '#334155' },
  linkBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  linkBtnText: { fontSize: 13, fontWeight: '700', color: TEAL },

  stateBox: { alignItems: 'center', gap: 8, paddingVertical: 40, paddingHorizontal: 16 },
  stateTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  stateText: { fontSize: 13, color: '#64748B', textAlign: 'center' },
  retryBtn: { backgroundColor: TEAL, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 8 },
  retryBtnText: { color: '#FFFFFF', fontWeight: '700' },
});
