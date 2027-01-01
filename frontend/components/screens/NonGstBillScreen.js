import React, { useState, useEffect, useCallback } from 'react';
import {
  View, ScrollView, TextInput, Pressable, Image, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import AppBar from '@/components/ui/AppBar';
import DateField from '@/components/ui/DateField';
import PrimaryButton from '@/components/ui/PrimaryButton';
import SecondaryButton from '@/components/ui/SecondaryButton';
import { billApi, getFileUrl, NON_GST_REASONS } from '@/services/api';
import { formatDDMMYYYY } from '@/utils/dateFormat';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

const FIELD_LABEL = {
  amount: 'Amount',
  invoiceDate: 'Date',
  invoiceNumber: 'Number',
  nonGstReason: 'Reason',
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
    Alert.alert('Photo', 'Choose photo from', [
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
    if (!reason) { setFormError('Reason chunein'); return; }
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
        Alert.alert('Old Date', err.message, [
          { text: 'No', style: 'cancel' },
          { text: 'Yes, Save', onPress: () => save(true) },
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
      'Archive Bill?',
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

  const title = isEdit ? `Bill Without GST ${existingBill.invoiceNumber || ''}`.trim() : 'Bill Without GST';

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <AppBar title={title} onBack={onBack} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {distributor?.name ? <ThemedText style={styles.distributor}>{distributor.name}</ThemedText> : null}
            <View style={styles.infoBox}>
              <MaterialIcons name="info-outline" size={16} color={Colors.light.warning} />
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
              placeholder="Auto number if left blank"
              placeholderTextColor={Colors.light.placeholder}
              autoCapitalize="characters"
            />

            <ThemedText style={styles.label}>Reason *</ThemedText>
            <View style={styles.reasons}>
              {NON_GST_REASONS.map((r) => (
                <Pressable
                  key={r.code}
                  onPress={() => setReason(r.code)}
                  style={[styles.reason, reason === r.code && styles.reasonActive]}
                >
                  <MaterialIcons
                    name={reason === r.code ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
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
              placeholder="Optional"
              placeholderTextColor={Colors.light.placeholder}
            />

            <ThemedText style={styles.label}>Photo (optional)</ThemedText>
            {photo || photoPath ? (
              <Image source={{ uri: photo ? photo.uri : getFileUrl(photoPath) }} style={styles.photo} resizeMode="cover" />
            ) : null}
            <SecondaryButton
              title={photo || photoPath ? 'Change Photo' : 'Add Photo'}
              icon="photo-camera"
              onPress={choosePhoto}
            />

            {formError ? <ThemedText style={styles.error}>{formError}</ThemedText> : null}

            <View style={{ height: 12 }} />
            <PrimaryButton title={isEdit ? 'Save Changes' : 'Add Bill'} icon="check-circle-outline" onPress={() => save(false)} loading={saving} />

            {isEdit && (
              <>
                <View style={{ height: 10 }} />
                <SecondaryButton title="Archive" icon="archive" onPress={archive} borderColor={Colors.light.dangerBorder} textColor={Colors.light.danger} />

                {history.length > 0 && (
                  <View style={styles.history}>
                    <ThemedText style={styles.historyTitle}>Edit History</ThemedText>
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

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  content: { padding: 16 },
  distributor: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, marginBottom: 8 },
  infoBox: {
    flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: Colors.light.warningLight,
    borderRadius: Radius.md, padding: 10, borderWidth: 1, borderColor: Colors.light.warningBorder, marginBottom: 16,
  },
  infoText: { flex: 1, fontSize: FontSize.small, color: Colors.light.warning },
  label: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted, marginBottom: 6, marginTop: 4, textTransform: 'uppercase', },
  input: {
    backgroundColor: Colors.light.card, borderWidth: 1.5, borderColor: Colors.light.border, borderRadius: Radius.sm,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: FontSize.body, color: Colors.light.text, marginBottom: 12,
  },
  reasons: { gap: 8, marginBottom: 12 },
  reason: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.light.card,
    borderWidth: 1.5, borderColor: Colors.light.border, borderRadius: Radius.md, padding: 12,
  },
  reasonActive: { borderColor: Colors.light.primary, backgroundColor: Colors.light.successLight },
  reasonText: { fontSize: FontSize.body, color: Colors.light.textMuted },
  reasonTextActive: { color: Colors.light.primary, fontWeight: '700' },
  photo: { width: '100%', height: 180, borderRadius: Radius.md, marginBottom: 8, backgroundColor: Colors.light.lightGray },
  error: { color: Colors.light.danger, fontSize: FontSize.body, marginTop: 10 },
  history: { marginTop: 20, backgroundColor: Colors.light.card, borderRadius: Radius.md, padding: 12, borderWidth: 1, borderColor: Colors.light.border },
  historyTitle: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text, marginBottom: 8 },
  historyRow: { paddingVertical: 6, borderTopWidth: 1, borderTopColor: Colors.light.lightGray },
  historyDate: { fontSize: FontSize.small, color: Colors.light.textMuted },
  historyText: { fontSize: FontSize.small, color: Colors.light.textMuted },
  historyNote: { fontSize: FontSize.small, color: Colors.light.warning },
}));
