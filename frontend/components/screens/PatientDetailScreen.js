import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import BottomInsetSpacer from '@/components/ui/BottomInsetSpacer';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import PrimaryButton from '@/components/ui/PrimaryButton';
import SecondaryButton from '@/components/ui/SecondaryButton';
import {
  getDosageSummary,
  getPackQuantity,
  getDosageFieldConfig,
  normalizeDosageForm,
  toNumber,
} from '@/utils/dosageForms';
import { callPatient, messagePatientOnWhatsApp, buildRefillReminderMessage } from '@/utils/contactActions';
import { formatDDMMYYYYOr } from '@/utils/dateFormat';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

function formatDate(date) {
  return formatDDMMYYYYOr(date, '-');
}

function getRunOutStatus(daysLeft) {
  if (daysLeft === null || daysLeft === undefined) return { color: Colors.light.textMuted, label: 'Unknown' };
  if (daysLeft < 0) return { color: Colors.light.danger, label: `${Math.abs(daysLeft)}d overdue` };
  if (daysLeft === 0) return { color: Colors.light.danger, label: 'Runs out today' };
  if (daysLeft <= 7) return { color: Colors.light.warning, label: `${daysLeft}d left` };
  return { color: Colors.light.success, label: `${daysLeft}d left` };
}

/**
 * One medicine card with computed supply info
 */
const MedicineCard = ({ medicine }) => {
  const status = getRunOutStatus(medicine.daysLeft);

  return (
    <View style={styles.medicineCard}>
      <View style={styles.medicineCardTop}>
        <ThemedText style={styles.medicineName}>{medicine.name}</ThemedText>
        <View style={[styles.statusPill, { backgroundColor: status.color + '15' }]}>
          <ThemedText style={[styles.statusPillText, { color: status.color }]}>
            {status.label}
          </ThemedText>
        </View>
      </View>
      <ThemedText style={styles.medicineMeta}>{getDosageSummary(medicine)}</ThemedText>
      <View style={styles.medicineFooterRow}>
        <ThemedText style={styles.medicineRunOut}>
          Runs out: {formatDate(medicine.runOutDate)}
        </ThemedText>
        {medicine.lowStock && <Chip label="Low stock" variant="danger" />}
      </View>
    </View>
  );
};

/**
 * Confirm Pickup Modal — lets the pharmacist review/adjust the actual
 * quantity dispensed per medicine before resetting the cycle.
 */
const ConfirmPickupModal = ({ visible, medicines, syncItems, onClose, onConfirm, isLoading }) => {
  const [quantities, setQuantities] = useState({});

  const getDefault = useCallback((medicine) => {
    const normalQuantity = getPackQuantity(medicine);
    const syncItem = syncItems.find((s) => s.medicineId === medicine.id);
    const extra = syncItem ? syncItem.extraAmount ?? syncItem.extraTablets ?? 0 : 0;
    return String(normalQuantity + extra);
  }, [syncItems]);

  React.useEffect(() => {
    if (visible) {
      const initial = {};
      medicines.forEach((m) => {
        initial[m.id] = getDefault(m);
      });
      setQuantities(initial);
    }
  }, [visible, medicines, getDefault]);

  const handleConfirm = () => {
    const updates = medicines.map((m) => {
      const dosageForm = normalizeDosageForm(m.dosageForm);
      const config = getDosageFieldConfig(dosageForm);
      const enteredQuantity = parseFloat(quantities[m.id]) || 0;
      const packField = config.fields[0]?.key;

      if (dosageForm === 'tablet') {
        const tabletsPerStrip = toNumber(m.tabletsPerStrip || m.dosageDetails?.tabletsPerStrip);
        const stripsDispensed = tabletsPerStrip > 0 ? enteredQuantity / tabletsPerStrip : 0;
        return {
          medicineId: m.id,
          dosageForm,
          stripsDispensed,
          tabletsPerStrip,
          dosePerDay: toNumber(m.dosePerDay || m.dosageDetails?.dosePerDay),
          dosageDetails: {
            stripsDispensed,
            tabletsPerStrip,
            dosePerDay: toNumber(m.dosePerDay || m.dosageDetails?.dosePerDay),
          },
        };
      }

      return {
        medicineId: m.id,
        dosageForm,
        dosePerDay: toNumber(m.dosePerDay || m.dosageDetails?.dosePerDay),
        dosageDetails: {
          ...(m.dosageDetails || {}),
          [packField]: enteredQuantity,
        },
      };
    });
    onConfirm(updates);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalContainer}
        >
          <View style={styles.modalHeader}>
            <ThemedText style={styles.modalTitle}>Confirm Pickup</ThemedText>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={24} color={Colors.light.text} />
            </Pressable>
          </View>
          <ThemedText style={styles.modalSubtitle}>
            Aaj jitni qty di wo bharein. Naya cycle aaj se shuru hoga.
          </ThemedText>

          <ScrollView style={styles.modalScroll}>
            {medicines.map((m) => {
              const syncItem = syncItems.find((s) => s.medicineId === m.id);
              return (
                <View key={m.id} style={styles.modalMedicineRow}>
                  <ThemedText style={styles.modalMedicineName}>{m.name}</ThemedText>
                  {syncItem && (
                    <ThemedText style={styles.modalSyncHint}>
                      Sync recommends +{syncItem.extraAmount ?? syncItem.extraTablets} {syncItem.quantityLabel || 'units'} to align refills
                    </ThemedText>
                  )}
                  <TextInput
                    style={styles.modalInput}
                    value={quantities[m.id] ?? ''}
                    onChangeText={(v) => setQuantities((prev) => ({ ...prev, [m.id]: v }))}
                    keyboardType="decimal-pad"
                    placeholder="Quantity given today"
                    placeholderTextColor={Colors.light.placeholder}
                  />
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.modalButtonRow}>
            <PrimaryButton
              title="Confirm Pickup"
              icon="check"
              onPress={handleConfirm}
              loading={isLoading}
              disabled={isLoading}
            />
          </View>
          <BottomInsetSpacer />
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};

/**
 * PatientDetailScreen
 * Patient profile, medicines, sync recommendation, reminder + pickup actions
 */
export default function PatientDetailScreen({
  patient,
  onBack,
  onEdit,
  onDelete,
  onSendReminder,
  onConfirmPickup,
  loading = false,
  actionLoading = false,
}) {
  const [pickupModalVisible, setPickupModalVisible] = useState(false);

  const sync = patient?.sync || { targetDate: null, items: [] };
  const activeMedicines = useMemo(
    () => (patient?.medicines || []).filter((m) => m.isActive),
    [patient]
  );

  if (!patient) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <AppBar title="Patient" onBack={onBack} />
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={Colors.light.primary} />
          </View>
        </SafeAreaView>
      </ThemedView>
    );
  }

  const handleDelete = () => {
    Alert.alert(
      'Delete Patient',
      `"${patient.name}" delete karein? Ye wapas nahi hoga.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: onDelete },
      ]
    );
  };

  const handleSendReminder = () => {
    Alert.alert(
      'Send Reminder',
      `${patient.name} ka refill reminder note karein? Abhi WhatsApp ya SMS nahi jata.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Send', onPress: onSendReminder },
      ]
    );
  };

  const handleConfirmPickup = (updates) => {
    setPickupModalVisible(false);
    onConfirmPickup(updates);
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar title="Patient Details" onBack={onBack} />

        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <Card style={styles.profileCard}>
            <View style={styles.profileHeader}>
              <View style={styles.avatarLarge}>
                <ThemedText style={styles.avatarTextLarge}>
                  {(patient.name || 'P').charAt(0).toUpperCase()}
                </ThemedText>
              </View>
              <View style={styles.profileInfo}>
                <ThemedText style={styles.profileName}>{patient.name}</ThemedText>
                <ThemedText style={styles.profilePhone}>{patient.phone}</ThemedText>
              </View>
            </View>
            {patient.notes && (
              <View style={styles.notesSection}>
                <ThemedText style={styles.notesLabel}>Notes</ThemedText>
                <ThemedText style={styles.notesText}>{patient.notes}</ThemedText>
              </View>
            )}
          </Card>

          <View style={styles.actionButtons}>
            <SecondaryButton
              title="Call"
              icon="call"
              borderColor={Colors.light.primary}
              textColor={Colors.light.primary}
              onPress={() => callPatient(patient.phone)}
              style={styles.actionButton}
            />
            <SecondaryButton
              title="WhatsApp"
              icon="chat"
              borderColor={Colors.light.primary}
              textColor={Colors.light.primary}
              onPress={() => messagePatientOnWhatsApp(patient.phone, buildRefillReminderMessage(patient))}
              style={styles.actionButton}
            />
          </View>

          <View style={styles.actionButtons}>
            <SecondaryButton title="Edit" icon="edit" onPress={onEdit} style={styles.actionButton} />
            <SecondaryButton
              title="Delete"
              icon="delete-outline"
              borderColor={Colors.light.danger}
              textColor={Colors.light.danger}
              onPress={handleDelete}
              style={styles.actionButton}
            />
          </View>

          {sync.items.length > 0 && (
            <Card style={styles.syncCard}>
              <View style={styles.syncHeader}>
                <MaterialIcons name="sync" size={20} color={Colors.light.primary} />
                <ThemedText style={styles.sectionTitle}>Medication Sync Recommendation</ThemedText>
              </View>
              <ThemedText style={styles.syncTargetText}>
                Target common refill date: {formatDate(sync.targetDate)}
              </ThemedText>
              {sync.items.map((item) => (
                <View key={item.medicineId} style={styles.syncItemRow}>
                  <ThemedText style={styles.syncItemName}>{item.name}</ThemedText>
                  <ThemedText style={styles.syncItemDetail}>
                    Short-fill +{item.extraAmount ?? item.extraTablets} {item.quantityLabel || 'units'} to bridge {item.gapDays}d
                  </ThemedText>
                </View>
              ))}
            </Card>
          )}

          <View style={styles.medicinesHeader}>
            <ThemedText style={styles.sectionTitle}>Medicines</ThemedText>
            <ThemedText style={styles.medicinesCount}>{activeMedicines.length}</ThemedText>
          </View>

          {activeMedicines.length === 0 ? (
            <View style={styles.emptyMedicines}>
              <MaterialIcons name="medical-services" size={40} color={Colors.light.textMuted} />
              <ThemedText style={styles.emptyMedicinesText}>
                Koi medicine nahi hai. Edit dabakar jodein.
              </ThemedText>
            </View>
          ) : (
            activeMedicines.map((m) => <MedicineCard key={m.id} medicine={m} />)
          )}

          <View style={styles.bottomActions}>
            <SecondaryButton
              title="Send Reminder"
              icon="sms"
              onPress={handleSendReminder}
              style={styles.bottomActionButton}
            />
            <PrimaryButton
              title="Confirm Pickup"
              icon="check-circle-outline"
              onPress={() => setPickupModalVisible(true)}
              disabled={activeMedicines.length === 0}
            />
          </View>
        </ScrollView>

        <ConfirmPickupModal
          visible={pickupModalVisible}
          medicines={activeMedicines}
          syncItems={sync.items}
          onClose={() => setPickupModalVisible(false)}
          onConfirm={handleConfirmPickup}
          isLoading={actionLoading}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  safeArea: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scrollContent: { padding: 16, paddingBottom: 40 },
  profileCard: { padding: 20, marginBottom: 12 },
  profileHeader: { flexDirection: 'row', alignItems: 'center' },
  avatarLarge: {
    width: 64,
    height: 64,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Colors.light.primaryBorder,
  },
  avatarTextLarge: { fontSize: FontSize.title, fontWeight: '700', color: Colors.light.primary },
  profileInfo: { marginLeft: 16, flex: 1 },
  profileName: { fontSize: FontSize.title, fontWeight: '700', color: Colors.light.text },
  profilePhone: { fontSize: FontSize.body, color: Colors.light.textMuted, marginTop: 4 },
  notesSection: {
    marginTop: 16,
    padding: 14,
    backgroundColor: Colors.light.warningLight,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.warningBorder,
  },
  notesLabel: { fontSize: FontSize.small, color: Colors.light.warning, fontWeight: '600' },
  notesText: { fontSize: FontSize.body, color: Colors.light.warning, marginTop: 4 },
  actionButtons: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  actionButton: { flex: 1 },
  syncCard: {
    padding: 16,
    marginBottom: 12,
    backgroundColor: Colors.light.primaryLight,
    borderColor: Colors.light.primaryBorder,
  },
  syncHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  syncTargetText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.primary, marginBottom: 10 },
  syncItemRow: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.light.primaryBorder,
  },
  syncItemName: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  syncItemDetail: { fontSize: FontSize.small, color: Colors.light.primary, marginTop: 2 },
  sectionTitle: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.textMuted,
    textTransform: 'uppercase',
  },
  medicinesHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  medicinesCount: { fontSize: FontSize.body, color: Colors.light.textMuted },
  emptyMedicines: { alignItems: 'center', paddingVertical: 32 },
  emptyMedicinesText: { fontSize: FontSize.body, color: Colors.light.textMuted, marginTop: 12, textAlign: 'center' },
  medicineCard: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  medicineCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  medicineName: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, flex: 1, marginRight: 8 },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.sm },
  statusPillText: { fontSize: FontSize.small, fontWeight: '700' },
  medicineMeta: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 6 },
  medicineFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  medicineRunOut: { fontSize: FontSize.small, color: Colors.light.textMuted, fontWeight: '600' },
  bottomActions: { marginTop: 8, gap: 12 },
  bottomActionButton: {},
  modalOverlay: { flex: 1, backgroundColor: Colors.light.overlay, justifyContent: 'flex-end' },
  modalContainer: {
    backgroundColor: Colors.light.card,
    borderTopLeftRadius: Radius.md,
    borderTopRightRadius: Radius.md,
    maxHeight: '85%',
    padding: 20,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text },
  modalSubtitle: { fontSize: FontSize.body, color: Colors.light.textMuted, marginTop: 8, marginBottom: 16, },
  modalScroll: { maxHeight: 360 },
  modalMedicineRow: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 12,
    marginBottom: 12,
  },
  modalMedicineName: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  modalSyncHint: { fontSize: FontSize.small, color: Colors.light.primary, marginTop: 4, marginBottom: 8, },
  modalInput: {
    backgroundColor: Colors.light.card,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: FontSize.body,
    color: Colors.light.text,
    marginTop: 8,
  },
  modalButtonRow: { marginTop: 12 },
}));
