import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as FileSystem from 'expo-file-system/legacy';
import { ThemedText } from '@/components/themed-text';
import AppBar from '@/components/ui/AppBar';
import Toast from '@/components/ui/Toast';
import { useAuth } from '@/contexts/AuthContext';
import { monthlyReportApi } from '@/services/api';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';
import { EXPIRY_COLORS } from '@/utils/expiryStatus';

/**
 * Monthly Expiry Report: made on the 1st (08:00 IST) for the previous month.
 * Counts, batches and qty only. No rupee figures (rate data is not reliable yet).
 * Excel is an optional download; the report itself lives here.
 */

const AMBER_DARK = Colors.light.warning;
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
        <ThemedText style={styles.itemName}>{r.product || 'Unnamed item'}</ThemedText>
        <ThemedText style={styles.itemMeta}>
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
    || (tone === 'amber' ? { text: AMBER_DARK, bg: AMBER_TINT } : { text: Colors.light.primary, bg: Colors.light.primaryLight });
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
        {count > 0 && <MaterialIcons name={open ? 'expand-less' : 'expand-more'} size={24} color={Colors.light.icon} />}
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
        setToast({ visible: true, message: `${fileName} save ho gayi, par is app version me share nahi hota.`, type: 'warning', title: 'Saved' });
        return;
      }
      if (!(await Sharing.isAvailableAsync())) {
        setToast({ visible: true, message: `${fileName} save ho gayi, par is phone me share nahi hota.`, type: 'warning', title: 'Saved' });
        return;
      }
      await Sharing.shareAsync(fileUri, { mimeType, dialogTitle: fileName, UTI: 'org.openxmlformats.spreadsheetml.sheet' });
    } catch (e) {
      setToast({ visible: true, message: e.message || 'Download nahi hua', type: 'error', title: 'Excel' });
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
              <ActivityIndicator color={Colors.light.primary} />
            </View>
          ) : months.length === 0 && !error ? (
            <View style={styles.stateBox}>
              <MaterialIcons name="event-note" size={40} color={Colors.light.primary} />
              <ThemedText style={styles.stateTitle}>No Reports Yet</ThemedText>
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
                    <ActivityIndicator size="small" color={Colors.light.primary} />
                  ) : (
                    <MaterialIcons name="file-download" size={16} color={Colors.light.primary} />
                  )}
                  <ThemedText style={styles.excelBtnText}>Excel</ThemedText>
                </Pressable>
              </View>

              {/* Headline numbers */}
              <View style={styles.tiles}>
                <View style={[styles.tile, { backgroundColor: EXPIRY_COLORS.expired.bg }]}>
                  <ThemedText style={[styles.tileNum, { color: EXPIRY_COLORS.expired.text }]}>{s.expiredCount}</ThemedText>
                  <ThemedText style={[styles.tileLabel, { color: EXPIRY_COLORS.expired.text }]}>Expired last month</ThemedText>
                </View>
                <View style={[styles.tile, { backgroundColor: EXPIRY_COLORS.within30.bg }]}>
                  <ThemedText style={[styles.tileNum, { color: EXPIRY_COLORS.within30.text }]}>{s.expiringIn30}</ThemedText>
                  <ThemedText style={styles.tileLabel}>Next 30 days</ThemedText>
                </View>
              </View>
              <View style={styles.tiles}>
                <View style={styles.tileSmall}>
                  <ThemedText style={[styles.tileSmallNum, { color: EXPIRY_COLORS.within90.accent }]}>{s.expiringIn31to60}</ThemedText>
                  <ThemedText style={styles.tileLabel}>31-60 days</ThemedText>
                </View>
                <View style={styles.tileSmall}>
                  <ThemedText style={[styles.tileSmallNum, { color: EXPIRY_COLORS.within90.accent }]}>{s.expiringIn61to90}</ThemedText>
                  <ThemedText style={styles.tileLabel}>61-90 days</ThemedText>
                </View>
                <View style={styles.tileSmall}>
                  <ThemedText style={styles.tileSmallNum}>{s.qtyMissingCount}</ThemedText>
                  <ThemedText style={styles.tileLabel}>Qty not entered</ThemedText>
                </View>
              </View>

              <ThemedText style={styles.groupTitle}>Last month ({report.monthLabel})</ThemedText>
              <Section
                title="Expired"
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

              <ThemedText style={styles.groupTitle}>Expiring Next</ThemedText>
              <Section title="0-30 days" count={soon.d0_30.length} tone="within30" defaultOpen>
                {soon.d0_30.map((r) => <ItemRow key={r.billItemId} r={r} right={`${r.daysLeft}d`} />)}
              </Section>
              <Section title="31-60 days" count={soon.d31_60.length} tone="within90">
                {soon.d31_60.map((r) => <ItemRow key={r.billItemId} r={r} right={`${r.daysLeft}d`} />)}
              </Section>
              <Section title="61-90 days" count={soon.d61_90.length} tone="within90">
                {soon.d61_90.map((r) => <ItemRow key={r.billItemId} r={r} right={`${r.daysLeft}d`} />)}
              </Section>

              <ThemedText style={styles.groupTitle}>Qty not entered</ThemedText>
              <Section
                title="Batches within 90 days without qty"
                count={s.qtyMissingCount}
                tone="amber"
                note={s.qtyMissingCount ? 'Needs Attention screen par qty daalo, tabhi agli report sahi banegi' : null}
              >
                {report.qtyMissing.map((r) => <ItemRow key={`q${r.billItemId}`} r={r} right={ddmmyyyy(r.expiry)} />)}
                <Pressable style={styles.linkBtn} onPress={() => router.push('/expiry')}>
                  <ThemedText style={styles.linkBtnText}>Enter Qty</ThemedText>
                  <MaterialIcons name="chevron-right" size={20} color={Colors.light.primary} />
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

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: Colors.light.surface },
  content: { padding: 16 },
  monthBar: { paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  monthChip: { borderRadius: Radius.sm, borderWidth: 1, borderColor: Colors.light.border, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: Colors.light.card },
  monthChipActive: { backgroundColor: Colors.light.primaryLight, borderColor: Colors.light.primary },
  monthChipText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.textMuted },
  monthChipTextActive: { color: Colors.light.primary, fontWeight: '700' },

  headRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 12 },
  title: { fontSize: FontSize.title, fontWeight: '800', color: Colors.light.text },
  subtitle: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 2 },
  excelBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: Colors.light.primaryBorder,
    borderRadius: Radius.sm, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: Colors.light.card,
  },
  excelBtnText: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.primary },

  tiles: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  tile: { flex: 1, borderRadius: Radius.sm, padding: 14 },
  tileNum: { fontSize: FontSize.title, fontWeight: '800' },
  tileLabel: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted, marginTop: 2 },
  tileSmall: { flex: 1, borderRadius: Radius.md, padding: 12, backgroundColor: Colors.light.card, borderWidth: 1, borderColor: Colors.light.border },
  tileSmallNum: { fontSize: FontSize.title, fontWeight: '800', color: Colors.light.text },

  groupTitle: { fontSize: FontSize.heading, fontWeight: '800', color: Colors.light.text, marginTop: 16, marginBottom: 8 },
  section: { backgroundColor: Colors.light.card, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.light.border, marginBottom: 8, },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  countPill: { minWidth: 36, borderRadius: Radius.sm, paddingHorizontal: 8, paddingVertical: 4, alignItems: 'center' },
  countPillText: { fontSize: FontSize.heading, fontWeight: '800' },
  sectionTitle: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  sectionNote: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 1 },
  sectionBody: { borderTopWidth: 1, borderTopColor: Colors.light.lightGray, paddingHorizontal: 12 },
  itemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.light.surface, gap: 8 },
  itemName: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  itemMeta: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 1 },
  itemRight: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.textMuted },
  linkBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  linkBtnText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.primary },

  stateBox: { alignItems: 'center', gap: 8, paddingVertical: 40, paddingHorizontal: 16 },
  stateTitle: { fontSize: FontSize.heading, fontWeight: '800', color: Colors.light.text },
  stateText: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center' },
  retryBtn: { borderWidth: 1, borderColor: Colors.light.primary, backgroundColor: Colors.light.card, borderRadius: Radius.sm, paddingHorizontal: 16, paddingVertical: 8 },
  retryBtnText: { color: Colors.light.primary, fontWeight: '700' },
}));
