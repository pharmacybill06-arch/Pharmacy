import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import AppBar from '@/components/ui/AppBar';
import { useAuth } from '@/contexts/AuthContext';
import { billApi } from '@/services/api';
import { PRICE_REASONS } from '@/constants/priceReasons';
import { Colors, FontSize, Radius, Spacing, themedStyles } from '@/constants/theme';

/**
 * How well the AI reads bill prices, over the last 14 days. The prices are only measured
 * for now: no other screen uses them until this report says they can be trusted.
 */
export default function PriceReportScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id;
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return;
    setError(null);
    billApi
      .getPriceCheckReport(userId)
      .then((res) => setReport(res.report))
      .catch((e) => setError(e.message || 'Report load nahi hui'));
  }, [userId, attempt]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <AppBar title="Bill Price Report" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content}>
        {error ? (
          <View style={styles.card}>
            <ThemedText style={styles.text}>{error}</ThemedText>
            <Pressable accessibilityRole="button" style={styles.retry} onPress={() => setAttempt((n) => n + 1)}>
              <ThemedText style={styles.retryText}>Retry</ThemedText>
            </Pressable>
          </View>
        ) : !report ? (
          <ActivityIndicator color={Colors.light.primary} />
        ) : (
          <>
            <View style={styles.card}>
              <ThemedText style={styles.summary}>{report.summary}</ThemedText>
              {report.total > 0 && (
                <ThemedText style={styles.text}>{report.bills} bill, {report.total} lines AI ne padhi</ThemedText>
              )}
            </View>

            {report.total > 0 && (
              <View style={styles.card}>
                <Row label="Check pass hua" count={report.pass} percent={report.passPercent} color={Colors.light.success} />
                <Row label="User ne theek kiya" count={report.fixed} percent={report.fixedPercent} color={Colors.light.info} />
                <Row label="Fail, theek nahi kiya" count={report.fail} percent={report.failPercent} color={Colors.light.warning} last />
              </View>
            )}

            {report.missedByCheck > 0 && (
              <View style={styles.card}>
                <ThemedText style={styles.text}>
                  {report.missedByCheck} line me check pass tha, phir bhi user ne number badla. Ye galti hisaab se nahi pakdi jaati, jaise galat MRP.
                </ThemedText>
              </View>
            )}

            {report.reasons.length > 0 && (
              <View style={styles.card}>
                <ThemedText style={styles.heading}>Kya match nahi hua</ThemedText>
                {report.reasons.map((r) => (
                  <View key={r.code} style={styles.reason}>
                    <ThemedText style={[styles.text, styles.grow]}>{PRICE_REASONS[r.code] || r.code}</ThemedText>
                    <ThemedText style={styles.reasonCount}>{r.count}</ThemedText>
                  </View>
                ))}
              </View>
            )}

            <ThemedText style={styles.text}>
              Ye prices abhi kisi aur screen me use nahi ho rahe. Chalu karne ka faisla is report ko dekh ke hoga.
            </ThemedText>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ label, count, percent, color, last }) {
  return (
    <View style={[styles.row, !last && styles.rowDivider]}>
      <ThemedText style={[styles.rowLabel, styles.grow]}>{label}</ThemedText>
      <ThemedText style={styles.text}>{count}</ThemedText>
      <ThemedText style={[styles.percent, { color }]}>{percent}%</ThemedText>
    </View>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  content: { padding: Spacing.lg, gap: Spacing.md },
  card: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.lg,
  },
  grow: { flex: 1 },
  summary: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, marginBottom: 4 },
  heading: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text, marginBottom: 4 },
  text: { fontSize: FontSize.small, color: Colors.light.textMuted },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.sm },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: Colors.light.lightGray },
  rowLabel: { fontSize: FontSize.body, color: Colors.light.text },
  percent: { fontSize: FontSize.title, fontWeight: '700', minWidth: 64, textAlign: 'right' },
  reason: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: 4 },
  reasonCount: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text },
  retry: {
    marginTop: Spacing.md,
    alignItems: 'center',
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.primary,
    paddingVertical: Spacing.md,
  },
  retryText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.primary },
}));
