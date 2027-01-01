import React, { useState, useCallback } from 'react';
import {
  View,
  FlatList,
  TextInput,
  Pressable,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import PrimaryButton from '@/components/ui/PrimaryButton';
import { callPatient, messagePatientOnWhatsApp, buildRefillReminderMessage } from '@/utils/contactActions';
import { SkeletonList } from '@/components/ui/Skeleton';
import PressableScale from '@/components/ui/PressableScale';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Days-left -> color/label, mirrors the expiry action-window thresholds
 */
function getRunOutStatus(daysLeft) {
  if (daysLeft === null || daysLeft === undefined) {
    return { color: Colors.light.textMuted, label: 'No medicines' };
  }
  if (daysLeft < 0) return { color: Colors.light.danger, label: `${Math.abs(daysLeft)}d overdue` };
  if (daysLeft === 0) return { color: Colors.light.danger, label: 'Runs out today' };
  if (daysLeft <= 7) return { color: Colors.light.warning, label: `Runs out in ${daysLeft}d` };
  return { color: Colors.light.success, label: `Runs out in ${daysLeft}d` };
}

/**
 * Patient List Item Component
 */
const PatientListItem = React.memo(({ item, onPress }) => {
  const status = getRunOutStatus(item.daysLeft);

  return (
    <PressableScale
      onPress={() => onPress(item)}
      style={({ pressed }) => [
        styles.patientCard,
        pressed && styles.patientCardPressed,
      ]}
    >
      <Card style={styles.patientCardInner}>
        <View style={styles.cardHeader}>
          <View style={styles.nameContainer}>
            <View style={styles.avatarCircle}>
              <ThemedText style={styles.avatarText}>
                {(item.name || 'P').charAt(0).toUpperCase()}
              </ThemedText>
            </View>
            <View style={styles.nameDetails}>
              <ThemedText style={styles.patientName}>
                {item.name}
              </ThemedText>
              <ThemedText style={styles.phoneText}>
                {item.phone}
              </ThemedText>
            </View>
          </View>
          <View style={styles.statusContainer}>
            <View style={[styles.statusDot, { backgroundColor: status.color }]} />
            <ThemedText style={[styles.statusLabel, { color: status.color }]}>
              {status.label}
            </ThemedText>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <View style={styles.infoChip}>
            <MaterialIcons name="medical-services" size={16} color={Colors.light.textMuted} />
            <ThemedText style={styles.infoText}>
              {item.medicines?.length || 0} medicine{item.medicines?.length === 1 ? '' : 's'}
            </ThemedText>
          </View>
          {item.lowStock && <Chip label="Low stock" variant="danger" />}
          <View style={styles.footerActions}>
            <Pressable
              onPress={(e) => { e.stopPropagation(); callPatient(item.phone); }}
              hitSlop={8}
              style={({ pressed }) => [styles.actionIconButton, pressed && styles.actionIconButtonPressed]}
            >
              <MaterialIcons name="call" size={16} color={Colors.light.primary} />
            </Pressable>
            <Pressable
              onPress={(e) => { e.stopPropagation(); messagePatientOnWhatsApp(item.phone, buildRefillReminderMessage(item)); }}
              hitSlop={8}
              style={({ pressed }) => [styles.actionIconButton, styles.whatsappButton, pressed && styles.actionIconButtonPressed]}
            >
              <MaterialIcons name="chat" size={16} color={Colors.light.whatsapp} />
            </Pressable>
          </View>
        </View>
      </Card>
    </PressableScale>
  );
});

PatientListItem.displayName = 'PatientListItem';

/**
 * Empty State Component
 */
const EmptyState = ({ onAddPress }) => (
  <View style={styles.emptyContainer}>
    <MaterialIcons name="medical-services" size={48} color={Colors.light.textMuted} />
    <ThemedText style={styles.emptyText}>No Patients Yet</ThemedText>
    <ThemedText style={styles.emptySubtext}>
      Refill yaad rakhne ke liye patient jodein
    </ThemedText>
    <PrimaryButton
      title="Add Patient"
      icon="add"
      onPress={onAddPress}
      style={styles.emptyButton}
    />
  </View>
);

/**
 * PatientsListScreen
 * Dashboard of patients sorted by soonest medicine run-out
 */
export default function PatientsListScreen({
  patients = [],
  onPatientPress,
  onAddPress,
  onBack,
  onRefresh,
  loading = false,
  refreshing = false,
}) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredPatients = useCallback(() => {
    if (!searchQuery.trim()) return patients;
    const query = searchQuery.toLowerCase();
    return patients.filter(
      (p) => p.name?.toLowerCase().includes(query) || p.phone?.includes(query)
    );
  }, [patients, searchQuery])();

  const dueSoonCount = patients.filter((p) => p.daysLeft !== null && p.daysLeft <= 7).length;
  const lowStockCount = patients.filter((p) => p.lowStock).length;

  const renderPatient = useCallback(({ item }) => (
    <PatientListItem item={item} onPress={onPatientPress} />
  ), [onPatientPress]);

  const keyExtractor = useCallback((item) => item.id, []);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar
          title="Refill Reminders"
          onBack={onBack}
          rightIcon="add"
          onRightPress={onAddPress}
        />

        <View style={styles.statsBar}>
          <View style={styles.statItem}>
            <ThemedText style={styles.statValue}>{patients.length}</ThemedText>
            <ThemedText style={styles.statLabel}>Patients</ThemedText>
          </View>
          <View style={styles.statItem}>
            <ThemedText style={[styles.statValue, { color: Colors.light.warning }]}>{dueSoonCount}</ThemedText>
            <ThemedText style={styles.statLabel}>Due in 7d</ThemedText>
          </View>
          <View style={styles.statItem}>
            <ThemedText style={[styles.statValue, { color: Colors.light.danger }]}>{lowStockCount}</ThemedText>
            <ThemedText style={styles.statLabel}>Low Stock</ThemedText>
          </View>
        </View>

        <View style={styles.searchContainer}>
          <View style={styles.searchBar}>
            <MaterialIcons name="search" size={20} color={Colors.light.iconMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search patients..."
              placeholderTextColor={Colors.light.placeholder}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {searchQuery.length > 0 && (
              <Pressable onPress={() => setSearchQuery('')}>
                <MaterialIcons name="cancel" size={20} color={Colors.light.iconMuted} />
              </Pressable>
            )}
          </View>
        </View>

        {loading && patients.length === 0 ? (
          <SkeletonList rows={7} />
        ) : patients.length === 0 ? (
          <EmptyState onAddPress={onAddPress} />
        ) : (
          <FlatList
            data={filteredPatients}
            renderItem={renderPatient}
            keyExtractor={keyExtractor}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[Colors.light.primary]}
                tintColor={Colors.light.primary}
              />
            }
            ListEmptyComponent={
              <View style={styles.noResultsContainer}>
                <MaterialIcons name="search" size={48} color={Colors.light.textMuted} />
                <ThemedText style={styles.noResultsText}>
                  Koi patient nahi mila: "{searchQuery}"
                </ThemedText>
              </View>
            }
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  safeArea: { flex: 1 },
  statsBar: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 16,
    backgroundColor: Colors.light.card,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  statItem: { flexGrow: 1, alignItems: 'center' },
  statValue: { fontSize: FontSize.title, fontWeight: '700', color: Colors.light.primary },
  statLabel: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  searchContainer: {
    padding: 16,
    backgroundColor: Colors.light.card,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  searchInput: { flex: 1, marginLeft: 10, fontSize: FontSize.body, color: Colors.light.text, fontWeight: '500' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 12, fontSize: FontSize.body, color: Colors.light.textMuted },
  listContent: { padding: 16 },
  patientCard: { marginBottom: 12 },
  patientCardPressed: { opacity: 0.7 },
  patientCardInner: { padding: 16, borderRadius: Radius.md },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  nameContainer: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  avatarText: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.primary },
  nameDetails: { marginLeft: 12, flex: 1 },
  patientName: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text },
  phoneText: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 2 },
  statusContainer: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusLabel: { fontSize: FontSize.small, fontWeight: '700' },
  cardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 12,
    gap: 8,
    alignItems: 'center',
  },
  infoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.lightGray,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    gap: 5,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  infoText: { fontSize: FontSize.small, color: Colors.light.textMuted },
  footerActions: { flexDirection: 'row', gap: 8, marginLeft: 'auto' },
  actionIconButton: {
    width: 30,
    height: 30,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  whatsappButton: { backgroundColor: Colors.light.successLight, borderColor: Colors.light.successBorder },
  actionIconButtonPressed: { opacity: 0.6 },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 },
  emptyText: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, marginTop: 16 },
  emptySubtext: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center', marginTop: 8, },
  emptyButton: { marginTop: 24 },
  noResultsContainer: { alignItems: 'center', paddingVertical: 48 },
  noResultsText: { fontSize: FontSize.body, color: Colors.light.textMuted, marginTop: 12 },
}));
