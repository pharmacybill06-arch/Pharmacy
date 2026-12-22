import React, { useState, useEffect, useCallback } from 'react';
import {
  View, StyleSheet, ScrollView, TextInput, Pressable, Image, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import AppBar from '@/components/ui/AppBar';
import DateField from '@/components/ui/DateField';
import PrimaryButton from '@/components/ui/PrimaryButton';
import SecondaryButton from '@/components/ui/SecondaryButton';
import { billApi, getFileUrl, NON_GST_REASONS } from '@/services/api';
import { formatDDMMYYYY } from '@/utils/dateFormat';
import { Colors } from '@/constants/theme';

const FIELD_LABEL = {
  amount: 'Amount',
  invoiceDate: 'Date',
  invoiceNumber: 'Number',
  nonGstReason: 'Wajah',
  note: 'Note',
  photo: 'Photo',
  archived: 'Archive',
};

function todayDdmmyyyy() {
  return formatDDMMYYYY(new Date());
}

function reasonLabel(code) {
  return NON_GST_REASONS.find((r) => r.code === code)?.label || code || '';
}

function historyValue(field, value) {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'nonGstReason') return reasonLabel(value);
  if (field === 'invoiceDate') return formatDDMMYYYY(value) || value;
  if (field === 'archived') return value === 'true' ? 'Archived' : 'Active';
  if (field === 'photo') return 'photo';
  return value;
}

/**
 * Bina GST ka bill — add (existingBill null) or edit. Amount + date + wajah only:
 * no items are asked and no stock goes in. Photo is optional and can be added later.
 * Delete is not offered: only Archive.
 */
export default function NonGstBillScreen({ distributor, userId, existingBill = null, onBack, onSaved, onArchived }) {
  const isEdit = !!existingBill;
  const [amount, setAmount] = useState(isEdit ? String(existingBill.grandTotal ?? '') : '');
  const [dateStr, setDateStr] = useState(isEdit ? formatDDMMYYYY(existingBill.invoiceDate) : todayDdmmyyyy());
  const [number, setNumber] = useState(isEdit ? existingBill.invoiceNumber || '' : '');
  const [reason, setReason] = useState(isEdit ? existingBill.nonGstReason : null);
  const [note, setNote] = useState(isEdit ? existingBill.remarks || '' : '');
  const [photo, setPhoto] = useState(null); // local, uploaded after save
  const [photoPath, setPhotoPath] = useState(isEdit ? existingBill.filePath || '' : '');
  const [history, setHistory] = useState([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);

  const loadHistory = useCallback(async () => {
    if (!isEdit) return;
    try {
      const res = await billApi.getBillEditHistory(existingBill.id);
      setHistory(res.history || []);
    } catch (e) { /* history is informational */ }
  }, [isEdit, existingBill]);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const pickPhoto = useCallback(async (source) => {
    try {
      let result;
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) { setFormError('Camera permission band hai. Settings me allow karein.'); return; }
        result = await ImagePicker.launchCameraAsync({ quality: 0.9 });
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) { setFormError('Gallery permission band hai. Settings me allow karein.'); return; }
        result = await ImagePicker.launchImageLibraryAsync({ quality: 0.9 });
      }
      if (result.canceled || !result.assets?.length) return;
      const m = await ImageManipulator.manipulateAsync(
        result.assets[0].uri,
        [{ resize: { width: 1600 } }],
        { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG }
      );
      if (isEdit) {
        // On an existing bill the photo is saved straight away
        const res = await billApi.uploadNonGstPhoto(userId, existingBill.id, m.uri, 'image/jpeg');
        setPhotoPath(res.bill?.filePath || '');
        loadHistory();
      } else {
        setPhoto({ uri: m.uri });
      }
    } catch (err) {
      setFormError(err.message || 'Photo save nahi hui');
    }
  }, [isEdit, userId, existingBill, loadHistory]);

  const choosePhoto = () => {
    Alert.alert('Photo', 'Kahan se?', [
      { text: 'Camera', onPress: () => pickPhoto('camera') },
      { text: 'Gallery', onPress: () => pickPhoto('gallery') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const save = useCallback(async (confirmOldDate = false) => {
    setFormError(null);
    const amountNum = parseFloat(amount);
    if (!(amountNum > 0)) { setFormError('Amount zaroori hai'); return; }
    if (!dateStr || dateStr.length !== 10) { setFormError('Date zaroori hai (DD-MM-YYYY)'); return; }
    if (!reason) { setFormError('Wajah chunein'); return; }
    setSaving(true);
    try {
      const payload = { amount: amountNum, invoiceDate: dateStr, invoiceNumber: number.trim(), nonGstReason: reason, note, confirmOldDate };
      let res;
      if (isEdit) {
        res = await billApi.updateNonGstBill(existingBill.id, payload);
      } else {
        res = await billApi.createNonGstBill(userId, { ...payload, distributorId: distributor.id });
        if (photo) {
          try {
            await billApi.uploadNonGstPhoto(userId, res.bill.id, photo.uri, 'image/jpeg');
          } catch (e) {
            Alert.alert('Photo save nahi hui', 'Bill save ho gaya. Photo baad me bill khol ke jod sakte hain.');
          }
        }
      }
      onSaved?.(res);
    } catch (err) {
      if (err.code === 'CONFIRM_OLD_INVOICE_DATE') {
        Alert.alert('Purani date', err.message, [
          { text: 'Na', style: 'cancel' },
          { text: 'Haan, sahi hai', onPress: () => save(true) },
        ]);
      } else {
        setFormError(err.details?.errors?.[0]?.message || err.message || 'Save nahi hua');
      }
    } finally {
      setSaving(false);
    }
  }, [amount, dateStr, number, reason, note, photo, isEdit, existingBill, userId, distributor, onSaved]);

  const archive = () => {
    Alert.alert(
      'Archive karein?',
      'Bill khata se hat jayega (delete nahi hoga). Is bill pe lagi payment advance me chali jayegi.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await billApi.archiveNonGstBill(existingBill.id);
              onArchived?.(res);
            } catch (err) {
              setFormError(err.message || 'Archive nahi hua');
            }
          },
        },
      ]
    );
  };

  const title = isEdit ? `Bina GST bill ${existingBill.invoiceNumber || ''}`.trim() : 'Bina GST ka bill';

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <AppBar title={title} onBack={onBack} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {distributor?.name ? <ThemedText style={styles.distributor}>{distributor.name}</ThemedText> : null}
            <View style={styles.infoBox}>
              <Ionicons name="information-circle-outline" size={16} color="#B45309" />
              <ThemedText style={styles.infoText}>Is bill ka stock nahi chadhega aur items nahi puche jayenge.</ThemedText>
            </View>

            <ThemedText style={styles.label}>Amount *</ThemedText>
            <TextInput
              style={styles.input}
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              placeholder="₹"
              placeholderTextColor={Colors.light.placeholder}
            />

            <DateField label="Date" value={dateStr} onChange={setDateStr} required />

            <ThemedText style={styles.label}>Number (optional)</ThemedText>
            <TextInput
              style={styles.input}
              value={number}
              onChangeText={setNumber}
              placeholder="Khali chhodein: app KB-001 jaisa number dega"
              placeholderTextColor={Colors.light.placeholder}
              autoCapitalize="characters"
            />

            <ThemedText style={styles.label}>Wajah *</ThemedText>
            <View style={styles.reasons}>
              {NON_GST_REASONS.map((r) => (
                <Pressable
                  key={r.code}
                  onPress={() => setReason(r.code)}
                  style={[styles.reason, reason === r.code && styles.reasonActive]}
                >
                  <Ionicons
                    name={reason === r.code ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={reason === r.code ? Colors.light.primary : Colors.light.iconMuted}
                  />
                  <ThemedText style={[styles.reasonText, reason === r.code && styles.reasonTextActive]}>{r.label}</ThemedText>
                </Pressable>
              ))}
            </View>

            <ThemedText style={styles.label}>Note (optional)</ThemedText>
            <TextInput
              style={[styles.input, { minHeight: 64, textAlignVertical: 'top' }]}
              value={note}
              onChangeText={setNote}
              multiline
              placeholder="Kuch likhna ho to"
              placeholderTextColor={Colors.light.placeholder}
            />

            <ThemedText style={styles.label}>Photo (optional)</ThemedText>
            {photo || photoPath ? (
              <Image source={{ uri: photo ? photo.uri : getFileUrl(photoPath) }} style={styles.photo} resizeMode="cover" />
            ) : null}
            <SecondaryButton
              title={photo || photoPath ? 'Photo badlein' : 'Photo jodo'}
              icon="camera-outline"
              onPress={choosePhoto}
            />

            {formError ? <ThemedText style={styles.error}>{formError}</ThemedText> : null}

            <View style={{ height: 12 }} />
            <PrimaryButton title={isEdit ? 'Save changes' : 'Bill jodo'} icon="checkmark-circle-outline" onPress={() => save(false)} loading={saving} />

            {isEdit && (
              <>
                <View style={{ height: 10 }} />
                <SecondaryButton title="Archive karein" icon="archive-outline" onPress={archive} borderColor="#FECACA" textColor="#DC2626" />

                {history.length > 0 && (
                  <View style={styles.history}>
                    <ThemedText style={styles.historyTitle}>Edit history</ThemedText>
                    {history.map((hRow) => (
                      <View key={hRow.id} style={styles.historyRow}>
                        <ThemedText style={styles.historyDate}>{formatDDMMYYYY(hRow.editedAt)}</ThemedText>
                        <ThemedText style={styles.historyText}>
                          {FIELD_LABEL[hRow.field] || hRow.field}: {historyValue(hRow.field, hRow.oldValue)} → {historyValue(hRow.field, hRow.newValue)}
                        </ThemedText>
                        {hRow.note ? <ThemedText style={styles.historyNote}>{hRow.note}</ThemedText> : null}
                      </View>
                    ))}
                  </View>
                )}
              </>
            )}
            <View style={{ height: 24 }} />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 16 },
  distributor: { fontSize: 15, fontWeight: '700', color: '#0F172A', marginBottom: 8 },
  infoBox: {
    flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#FFFBEB',
    borderRadius: 12, padding: 10, borderWidth: 1, borderColor: '#FDE68A', marginBottom: 16,
  },
  infoText: { flex: 1, fontSize: 12, color: '#92400E' },
  label: { fontSize: 12, fontWeight: '600', color: '#64748B', marginBottom: 6, marginTop: 4, textTransform: 'uppercase', letterSpacing: 0.3 },
  input: {
    backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: '#0F172A', marginBottom: 12,
  },
  reasons: { gap: 8, marginBottom: 12 },
  reason: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFFFFF',
    borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 12, padding: 12,
  },
  reasonActive: { borderColor: Colors.light.primary, backgroundColor: '#ECFDF5' },
  reasonText: { fontSize: 14, color: '#334155' },
  reasonTextActive: { color: Colors.light.primary, fontWeight: '700' },
  photo: { width: '100%', height: 180, borderRadius: 12, marginBottom: 8, backgroundColor: '#F1F5F9' },
  error: { color: '#DC2626', fontSize: 13, marginTop: 10 },
  history: { marginTop: 20, backgroundColor: '#FFFFFF', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#E2E8F0' },
  historyTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A', marginBottom: 8 },
  historyRow: { paddingVertical: 6, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  historyDate: { fontSize: 10, color: Colors.light.textMuted },
  historyText: { fontSize: 12, color: '#334155' },
  historyNote: { fontSize: 11, color: '#B45309' },
});
