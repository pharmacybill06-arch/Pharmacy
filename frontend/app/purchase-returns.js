import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  Modal,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import FormInput from '@/components/ui/FormInput';
import DateField from '@/components/ui/DateField';
import PrimaryButton from '@/components/ui/PrimaryButton';
import SecondaryButton from '@/components/ui/SecondaryButton';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Toast from '@/components/ui/Toast';
import BottomInsetSpacer from '@/components/ui/BottomInsetSpacer';
import { purchaseReturnApi, distributorApi } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { invalidateBillData } from '@/lib/queryClient';
import { formatDDMMYYYY, formatDDMMYYYYOr, ddmmyyyyToIso } from '@/utils/dateFormat';
import {
  RETURN_REASONS,
  RETURN_STATUS,
  reasonLabel,
  toBaseQty,
  formatQty,
  rupees,
} from '@/utils/purchaseReturn';
import { Colors, FontSize, Radius } from '@/constants/theme';

/**
 * Purchase Return — one screen, three ways in:
 *   - Distributor detail  "Return goods"      -> ?view=new&distributorId=…
 *   - Product batch row   "Return this batch" -> ?view=new&productId=…&batchId=…[&distributorId=…]
 *   - Expiry panel        "Return"            -> ?view=new&…&reason=NEAR_EXPIRY&billItemId=…
 * Without view=new it shows the list of returns (optionally for one distributor).
 * Saving takes the qty out of stock straight away; "Mark as Credited" puts the credit
 * in the distributor's ledger, where it settles bills like a payment.
 */
export default function PurchaseReturnsRoute() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { user } = useAuth();
  const userId = user?.id;
  const [view, setView] = useState(params.view === 'new' ? 'new' : 'list');
  const [selectedId, setSelectedId] = useState(params.returnId || null);
  const [toast, setToast] = useState({ visible: false, message: '', type: 'info', title: '' });
  const showToast = useCallback((message, type = 'info', title = '') => setToast({ visible: true, message, type, title }), []);

  const back = () => {
    if (view === 'detail' || (view === 'new' && params.view !== 'new')) {
      setView('list');
      setSelectedId(null);
    } else {
      router.back();
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        {view === 'new' ? (
          <NewReturnView
            userId={userId}
            params={params}
            onBack={back}
            showToast={showToast}
            onSaved={(ret) => {
              showToast(`${ret.returnNumber} save ho gaya. Stock kam ho gaya.`, 'success', 'Return');
              setSelectedId(ret.id);
              setView('detail');
            }}
          />
        ) : view === 'detail' && selectedId ? (
          <ReturnDetailView userId={userId} returnId={selectedId} onBack={back} showToast={showToast} />
        ) : (
          <ReturnListView
            userId={userId}
            distributorId={params.distributorId}
            onBack={back}
            onNew={() => setView('new')}
            onOpen={(id) => {
              setSelectedId(id);
              setView('detail');
            }}
          />
        )}
      </SafeAreaView>
      <Toast {...toast} onHide={() => setToast((t) => ({ ...t, visible: false }))} />
    </ThemedView>
  );
}

// ─── List ────────────────────────────────────────────────────────────────────

function ReturnListView({ userId, distributorId, onBack, onNew, onOpen }) {
  const [status, setStatus] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      setData(await purchaseReturnApi.list(userId, { distributorId, status }));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [userId, distributorId, status]);

  useEffect(() => {
    load();
  }, [load]);

  const returns = data?.returns || [];

  return (
    <>
      <AppBar title="Purchase Returns" onBack={onBack} rightIcon="add" onRightPress={onNew} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
      >
        {data?.totals && (
          <View style={styles.totalsRow}>
            <View style={styles.totalTile}>
              <ThemedText style={styles.totalLabel}>Credit pending</ThemedText>
              <ThemedText style={[styles.totalValue, { color: Colors.light.warning }]}>{data.totals.pendingCount} return{data.totals.pendingCount === 1 ? '' : 's'}</ThemedText>
            </View>
            <View style={styles.totalTile}>
              <ThemedText style={styles.totalLabel}>Credit received</ThemedText>
              <ThemedText style={[styles.totalValue, { color: Colors.light.success }]}>{rupees(data.totals.credited)}</ThemedText>
            </View>
          </View>
        )}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {[null, 'PENDING', 'CREDITED', 'REJECTED'].map((s) => (
            <Pressable key={s || 'all'} onPress={() => setStatus(s)} style={[styles.filterChip, status === s && styles.filterChipOn]}>
              <ThemedText style={[styles.filterChipText, status === s && styles.filterChipTextOn]}>
                {s ? RETURN_STATUS[s].label : 'All'}
              </ThemedText>
            </Pressable>
          ))}
        </ScrollView>

        {error ? (
          <ThemedText style={styles.errorText}>{error}</ThemedText>
        ) : !data && loading ? (
          <ActivityIndicator color={Colors.light.primary} style={{ marginTop: 32 }} />
        ) : returns.length === 0 ? (
          <View style={styles.emptyBox}>
            <MaterialIcons name="assignment-return" size={40} color={Colors.light.iconMuted} />
            <ThemedText style={styles.empty}>Koi return nahi hai.</ThemedText>
            <PrimaryButton title="Return Goods" icon="assignment-return" onPress={onNew} fullWidth={false} />
          </View>
        ) : (
          returns.map((r) => (
            <Pressable key={r.id} onPress={() => onOpen(r.id)}>
              <Card style={styles.card}>
                <View style={styles.rowBetween}>
                  <ThemedText style={styles.cardTitle}>{r.returnNumber} · {r.distributor?.name}</ThemedText>
                  <Chip label={RETURN_STATUS[r.status]?.label || r.status} variant={RETURN_STATUS[r.status]?.variant} />
                </View>
                <ThemedText style={styles.meta}>
                  {formatDDMMYYYYOr(r.returnDate)} · {reasonLabel(r.reason)} · {r.items.length} item{r.items.length === 1 ? '' : 's'}
                </ThemedText>
                {r.status === 'CREDITED' && (
                  <ThemedText style={styles.amountLine}>
                    Credited {rupees(r.creditedAmount)}
                    {r.creditNote?.returns?.length > 1 ? ` (credit note, ${r.creditNote.returns.length} returns)` : ''}
                  </ThemedText>
                )}
              </Card>
            </Pressable>
          ))
        )}
      </ScrollView>
    </>
  );
}

// ─── New return ──────────────────────────────────────────────────────────────

function NewReturnView({ userId, params, onBack, onSaved, showToast }) {
  const [distributors, setDistributors] = useState([]);
  const [distributorId, setDistributorId] = useState(params.distributorId || null);
  const [reason, setReason] = useState(RETURN_REASONS.some((r) => r.value === params.reason) ? params.reason : null);
  const [returnDate, setReturnDate] = useState(formatDDMMYYYY(new Date()));
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]); // { batch, packs, loose, sourceBillItemId }
  const [pickerOpen, setPickerOpen] = useState(false);
  const [distPickerOpen, setDistPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!userId) return;
    distributorApi
      .getDistributors(userId)
      .then((res) => setDistributors(res.distributors || []))
      .catch(() => {});
  }, [userId]);

  // Prefill from "Return this batch" / expiry panel
  useEffect(() => {
    if (!userId || !params.batchId) return;
    purchaseReturnApi
      .returnableBatches(userId, { productId: params.productId, distributorId: params.distributorId })
      .then((res) => {
        const batch = (res.batches || []).find((b) => b.batchId === params.batchId);
        if (!batch) {
          showToast('Is batch me stock nahi bacha', 'error', 'Return');
          return;
        }
        const wantBase = params.qtyBase ? Math.min(Number(params.qtyBase), batch.quantityBase) : batch.quantityBase;
        setLines([newLine(batch, wantBase, params.billItemId || null)]);
      })
      .catch((e) => showToast(e.message, 'error', 'Return'));
  }, [userId, params.batchId]); // eslint-disable-line react-hooks/exhaustive-deps

  const distributor = distributors.find((d) => d.id === distributorId);

  const updateLine = (idx, patch) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const save = async () => {
    const e = {};
    if (!distributorId) e.distributor = 'Distributor chuniye';
    if (!reason) e.reason = 'Reason chuniye';
    if (!ddmmyyyyToIso(returnDate)) e.returnDate = 'Date DD-MM-YYYY me daalein';
    if (lines.length === 0) e.items = 'Kam se kam ek batch add karein';
    lines.forEach((l, i) => {
      const q = toBaseQty(l.packs, l.loose, l.batch.packSize);
      if (!(q > 0)) e[`line${i}`] = 'Qty daalein';
      else if (q > l.batch.quantityBase + 0.0005) e[`line${i}`] = `Stock sirf ${l.batch.quantityLabel} hai`;
    });
    setErrors(e);
    if (Object.keys(e).length) return;

    try {
      setSaving(true);
      const res = await purchaseReturnApi.create(userId, {
        distributorId,
        reason,
        returnDate: ddmmyyyyToIso(returnDate),
        note: note.trim() || null,
        items: lines.map((l) => ({
          batchId: l.batch.batchId,
          qtyBase: toBaseQty(l.packs, l.loose, l.batch.packSize),
          sourceBillItemId: l.sourceBillItemId || undefined,
        })),
      });
      await invalidateBillData(userId);
      onSaved(res.purchaseReturn);
    } catch (err) {
      if (err.code === 'INSUFFICIENT_STOCK') {
        showToast(err.message, 'error', 'Stock kam hai');
      } else {
        showToast(err.message || 'Save nahi ho paya', 'error', 'Return');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <AppBar title="Return Goods" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ThemedText style={styles.sectionLabel}>Distributor *</ThemedText>
        <Pressable style={[styles.selectBox, errors.distributor && styles.selectBoxError]} onPress={() => setDistPickerOpen(true)}>
          <ThemedText style={distributor ? styles.selectText : styles.selectPlaceholder}>
            {distributor?.name || (distributorId ? 'Loading…' : 'Distributor chuniye')}
          </ThemedText>
          <MaterialIcons name="expand-more" size={16} color={Colors.light.textMuted} />
        </Pressable>
        {errors.distributor ? <ThemedText style={styles.fieldError}>{errors.distributor}</ThemedText> : null}

        <ThemedText style={styles.sectionLabel}>Reason *</ThemedText>
        <View style={styles.reasonWrap}>
          {RETURN_REASONS.map((r) => (
            <Pressable key={r.value} onPress={() => setReason(r.value)} style={[styles.filterChip, reason === r.value && styles.filterChipOn]}>
              <ThemedText style={[styles.filterChipText, reason === r.value && styles.filterChipTextOn]}>{r.label}</ThemedText>
            </Pressable>
          ))}
        </View>
        {errors.reason ? <ThemedText style={styles.fieldError}>{errors.reason}</ThemedText> : null}

        <DateField label="Return date" required value={returnDate} onChange={setReturnDate} error={errors.returnDate} />

        <View style={[styles.rowBetween, { marginTop: 8 }]}>
          <ThemedText style={styles.sectionLabel}>Items *</ThemedText>
          <Pressable onPress={() => setPickerOpen(true)} hitSlop={8} style={styles.addBtn}>
            <MaterialIcons name="add" size={16} color={Colors.light.primary} />
            <ThemedText style={styles.addBtnText}>Add Batch</ThemedText>
          </Pressable>
        </View>
        {errors.items ? <ThemedText style={styles.fieldError}>{errors.items}</ThemedText> : null}

        {lines.map((l, idx) => (
          <Card key={l.batch.batchId} style={styles.lineCard}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.cardTitle}>{l.batch.productName}</ThemedText>
                <ThemedText style={styles.meta}>
                  Batch {l.batch.batchNumber} · Exp {formatDDMMYYYYOr(l.batch.expiryDate)} · Stock {l.batch.quantityLabel}
                </ThemedText>
              </View>
              <Pressable onPress={() => setLines((p) => p.filter((_, i) => i !== idx))} hitSlop={10}>
                <MaterialIcons name="cancel" size={20} color={Colors.light.iconMuted} />
              </Pressable>
            </View>
            <View style={styles.qtyRow}>
              <View style={{ flex: 1 }}>
                <FormInput
                  label={(l.batch.packSize || 1) > 1 ? `${l.batch.packLabel}s` : `${l.batch.baseUnit}s`}
                  value={l.packs}
                  onChangeText={(t) => updateLine(idx, { packs: t })}
                  keyboardType="decimal-pad"
                />
              </View>
              {(l.batch.packSize || 1) > 1 && (
                <View style={{ flex: 1 }}>
                  <FormInput
                    label={`Loose ${l.batch.baseUnit}s`}
                    value={l.loose}
                    onChangeText={(t) => updateLine(idx, { loose: t })}
                    keyboardType="decimal-pad"
                  />
                </View>
              )}
            </View>
            {errors[`line${idx}`] ? <ThemedText style={styles.fieldError}>{errors[`line${idx}`]}</ThemedText> : null}
          </Card>
        ))}

        <View style={styles.noteField}>
          <FormInput label="Note" value={note} onChangeText={setNote} placeholder="Optional" multiline numberOfLines={2} />
        </View>

        <ThemedText style={styles.hint}>
          Save karte hi ye qty stock se nikal jaayegi aur sale me nahi bikegi. Credit milne par "Mark as Credited" karein.
        </ThemedText>
        <PrimaryButton title="Save Return" icon="check" onPress={save} loading={saving} disabled={saving} />
      </ScrollView>

      <BatchPicker
        visible={pickerOpen}
        userId={userId}
        distributorId={distributorId}
        excludeIds={lines.map((l) => l.batch.batchId)}
        onClose={() => setPickerOpen(false)}
        onPick={(batch) => {
          setPickerOpen(false);
          setLines((p) => [...p, newLine(batch, null, null)]);
        }}
      />
      <SelectSheet
        visible={distPickerOpen}
        title="Distributor"
        options={distributors.map((d) => ({ value: d.id, label: d.name }))}
        onClose={() => setDistPickerOpen(false)}
        onPick={(v) => {
          setDistributorId(v);
          setDistPickerOpen(false);
        }}
      />
    </KeyboardAvoidingView>
  );
}

function newLine(batch, qtyBase, sourceBillItemId) {
  const packSize = batch.packSize || 1;
  let packs = '';
  let loose = '';
  if (qtyBase != null && qtyBase > 0) {
    if (packSize > 1) {
      packs = String(Math.floor(qtyBase / packSize));
      const rest = Math.round((qtyBase - Math.floor(qtyBase / packSize) * packSize) * 1000) / 1000;
      loose = rest ? String(rest) : '';
    } else {
      packs = String(qtyBase);
    }
  }
  return { batch, packs, loose, sourceBillItemId };
}

// ─── Batch picker ────────────────────────────────────────────────────────────

function BatchPicker({ visible, userId, distributorId, excludeIds, onClose, onPick }) {
  const [q, setQ] = useState('');
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !userId) return undefined;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await purchaseReturnApi.returnableBatches(userId, { distributorId, q: q.trim() || undefined });
        setBatches(res.batches || []);
      } catch {
        setBatches([]);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [visible, userId, distributorId, q]);

  const shown = batches.filter((b) => !excludeIds.includes(b.batchId));

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetOverlay} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <ThemedText style={styles.sheetTitle}>Select Batch</ThemedText>
          <TextInput
            style={styles.searchInput}
            value={q}
            onChangeText={setQ}
            placeholder="Medicine name"
            placeholderTextColor={Colors.light.placeholder}
            autoFocus
          />
          <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
            {loading && <ActivityIndicator color={Colors.light.primary} style={{ marginVertical: 12 }} />}
            {!loading && shown.length === 0 && <ThemedText style={styles.empty}>Stock wala koi batch nahi mila</ThemedText>}
            {shown.map((b) => (
              <Pressable key={b.batchId} style={styles.pickRow} onPress={() => onPick(b)}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.cardTitle}>{b.productName}</ThemedText>
                  <ThemedText style={styles.meta}>
                    Batch {b.batchNumber} · Exp {formatDDMMYYYYOr(b.expiryDate)} · {b.quantityLabel}
                  </ThemedText>
                </View>
                {b.fromThisDistributor && <Chip label="From this distributor" variant="primary" />}
              </Pressable>
            ))}
          </ScrollView>
          <BottomInsetSpacer />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function SelectSheet({ visible, title, options, onClose, onPick }) {
  const [q, setQ] = useState('');
  const shown = useMemo(
    () => options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase())),
    [options, q]
  );
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetOverlay} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <ThemedText style={styles.sheetTitle}>{title}</ThemedText>
          <TextInput style={styles.searchInput} value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={Colors.light.placeholder} />
          <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
            {shown.map((o) => (
              <Pressable key={o.value} style={styles.pickRow} onPress={() => onPick(o.value)}>
                <ThemedText style={styles.cardTitle}>{o.label}</ThemedText>
              </Pressable>
            ))}
          </ScrollView>
          <BottomInsetSpacer />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ─── Detail ──────────────────────────────────────────────────────────────────

function ReturnDetailView({ userId, returnId, onBack, showToast }) {
  const [ret, setRet] = useState(null);
  const [error, setError] = useState(null);
  const [creditOpen, setCreditOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [undoCreditOpen, setUndoCreditOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setRet((await purchaseReturnApi.get(userId, returnId)).purchaseReturn);
    } catch (e) {
      setError(e.message);
    }
  }, [userId, returnId]);

  useEffect(() => {
    if (userId) load();
  }, [userId, load]);

  const act = async (fn, okMsg) => {
    try {
      setBusy(true);
      const res = await fn();
      if (res?.purchaseReturn) setRet(res.purchaseReturn);
      await invalidateBillData(userId);
      showToast(okMsg, 'success', ret?.returnNumber || 'Return');
      return true;
    } catch (e) {
      showToast(e.message, 'error', 'Return');
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <>
        <AppBar title="Return" onBack={onBack} />
        <ThemedText style={styles.errorText}>{error}</ThemedText>
      </>
    );
  }
  if (!ret) {
    return (
      <>
        <AppBar title="Return" onBack={onBack} />
        <ActivityIndicator color={Colors.light.primary} style={{ marginTop: 32 }} />
      </>
    );
  }

  const st = RETURN_STATUS[ret.status] || {};
  return (
    <>
      <AppBar title={ret.returnNumber} onBack={onBack} />
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={styles.card}>
          <View style={styles.rowBetween}>
            <ThemedText style={styles.cardTitle}>{ret.distributor?.name}</ThemedText>
            <Chip label={st.label || ret.status} variant={st.variant} />
          </View>
          <ThemedText style={styles.meta}>
            {formatDDMMYYYYOr(ret.returnDate)} · {reasonLabel(ret.reason)}
          </ThemedText>
          {ret.status === 'CREDITED' && ret.creditNote && (
            <>
              <ThemedText style={[styles.amountLine, { color: Colors.light.success }]}>
                Credited {rupees(ret.creditNote.creditedAmount)} on {formatDDMMYYYYOr(ret.creditNote.creditDate)}
              </ThemedText>
              <ThemedText style={styles.meta}>
                Credit note {ret.creditNote.creditNoteNumber || '(no number)'}
                {ret.creditNote.returns?.length > 1 ? ` · covers ${ret.creditNote.returns.map((r) => r.returnNumber).join(', ')}` : ''}
              </ThemedText>
            </>
          )}
          {ret.note ? <ThemedText style={styles.meta}>Note: {ret.note}</ThemedText> : null}
        </Card>

        <ThemedText style={styles.sectionLabel}>Items</ThemedText>
        {ret.items.map((it) => (
          <Card key={it.id} style={styles.lineCard}>
            <ThemedText style={styles.cardTitle}>{it.product?.name}</ThemedText>
            <ThemedText style={styles.meta}>
              Batch {it.batch?.batchNumber} · Exp {formatDDMMYYYYOr(it.batch?.expiryDate)} · {it.qtyLabel || formatQty(it.qtyBase, it.product)}
            </ThemedText>
          </Card>
        ))}

        {ret.creditNote?.payment && (
          <>
            <ThemedText style={styles.sectionLabel}>Adjusted in Ledger</ThemedText>
            <Card style={styles.lineCard}>
              {(ret.creditNote.payment.allocations || []).map((a, i) => (
                <ThemedText key={i} style={styles.meta}>
                  {a.allocationType === 'bill'
                    ? `Bill ${a.bill?.invoiceNumber || ''}`
                    : a.allocationType === 'opening_balance'
                      ? 'Opening balance'
                      : 'On account (advance)'}
                  : {rupees(a.allocatedAmount)}
                </ThemedText>
              ))}
            </Card>
          </>
        )}

        {ret.status === 'PENDING' && (
          <View style={{ gap: 10, marginTop: 12 }}>
            <PrimaryButton title="Mark as Credited" icon="done-all" onPress={() => setCreditOpen(true)} disabled={busy} />
            <SecondaryButton title="Reject" icon="close" onPress={() => setRejectOpen(true)} disabled={busy} borderColor={Colors.light.dangerBorder} textColor={Colors.light.danger} />
          </View>
        )}
        {ret.status === 'CREDITED' && ret.creditNote && (
          <View style={{ marginTop: 12 }}>
            <SecondaryButton title="Remove Credit Note" icon="assignment-return" onPress={() => setUndoCreditOpen(true)} disabled={busy} />
          </View>
        )}
        <View style={{ marginTop: 10 }}>
          <SecondaryButton title="Delete Return" icon="delete-outline" onPress={() => setDeleteOpen(true)} disabled={busy} borderColor={Colors.light.dangerBorder} textColor={Colors.light.danger} />
        </View>
      </ScrollView>

      <CreditSheet
        visible={creditOpen}
        ret={ret}
        busy={busy}
        onClose={() => setCreditOpen(false)}
        onSubmit={async (data) => {
          const ok = await act(() => purchaseReturnApi.markCredited(userId, ret.id, data), 'Credited. Ledger me credit line ban gayi.');
          if (ok) setCreditOpen(false);
        }}
      />
      <RejectSheet
        visible={rejectOpen}
        busy={busy}
        onClose={() => setRejectOpen(false)}
        onSubmit={async (restock) => {
          const ok = await act(() => purchaseReturnApi.markRejected(userId, ret.id, { restock }), restock ? 'Rejected. Stock wapas aa gaya.' : 'Rejected.');
          if (ok) setRejectOpen(false);
        }}
      />
      <ConfirmDialog
        visible={undoCreditOpen}
        title="Remove Credit Note?"
        message={`Ledger se ${rupees(ret.creditNote?.creditedAmount)} ka credit hat jaayega aur ${
          ret.creditNote?.returns?.length > 1 ? `${ret.creditNote.returns.map((r) => r.returnNumber).join(', ')} sab` : 'ye return'
        } wapas Pending ho jaayega. Stock nahi badlega.`}
        type="warning"
        confirmText="Remove"
        cancelText="Keep"
        onCancel={() => setUndoCreditOpen(false)}
        onConfirm={async () => {
          setUndoCreditOpen(false);
          const ok = await act(() => purchaseReturnApi.deleteCreditNote(userId, ret.creditNote.id), 'Credit note hata diya. Return wapas Pending hai.');
          if (ok) load();
        }}
      />
      <ConfirmDialog
        visible={deleteOpen}
        title="Delete Return?"
        message={
          ret.status === 'CREDITED'
            ? 'Stock wapas batch me aa jaayega aur ledger se credit hat jaayega.'
            : ret.status === 'REJECTED'
              ? 'Return list se hat jaayega. Stock nahi badlega.'
              : 'Stock wapas batch me aa jaayega.'
        }
        type="danger"
        confirmText="Delete"
        cancelText="Keep"
        onCancel={() => setDeleteOpen(false)}
        onConfirm={async () => {
          setDeleteOpen(false);
          const ok = await act(() => purchaseReturnApi.remove(userId, ret.id), 'Return delete ho gaya');
          if (ok) onBack();
        }}
      />
    </>
  );
}

function CreditSheet({ visible, ret, busy, onClose, onSubmit }) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(formatDDMMYYYY(new Date()));
  const [ref, setRef] = useState('');
  const [err, setErr] = useState(null);

  useEffect(() => {
    if (visible) {
      setAmount('');
      setDate(formatDDMMYYYY(new Date()));
      setRef('');
      setErr(null);
    }
  }, [visible, ret]);

  const submit = () => {
    const n = parseFloat(amount);
    if (!(n > 0)) return setErr('Actual credit amount daalein');
    const iso = ddmmyyyyToIso(date);
    if (!iso) return setErr('Date DD-MM-YYYY me daalein');
    onSubmit({ creditedAmount: n, creditDate: iso, creditNoteNumber: ref.trim() || undefined });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetOverlay} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <ThemedText style={styles.sheetTitle}>Mark as Credited</ThemedText>
          <ThemedText style={styles.meta}>
            Distributor ne jitna actual credit diya wo daalein. Ye ledger me payment ki tarah purane bills pe adjust hoga.
          </ThemedText>
          <FormInput label="Credited amount ₹" required value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
          <DateField label="Credit date" required value={date} onChange={setDate} />
          <FormInput label="Credit note no." value={ref} onChangeText={setRef} placeholder="Optional" />
          {err ? <ThemedText style={styles.fieldError}>{err}</ThemedText> : null}
          <PrimaryButton title="Save Credit" icon="check" onPress={submit} loading={busy} disabled={busy} />
          <BottomInsetSpacer />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function RejectSheet({ visible, busy, onClose, onSubmit }) {
  const [restock, setRestock] = useState(false);
  useEffect(() => {
    if (visible) setRestock(false);
  }, [visible]);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetOverlay} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <ThemedText style={styles.sheetTitle}>Reject Return</ThemedText>
          <Pressable style={styles.checkRow} onPress={() => setRestock((v) => !v)}>
            <MaterialIcons name={restock ? 'check-box' : 'check-box-outline-blank'} size={24} color={restock ? Colors.light.primary : Colors.light.iconMuted} />
            <ThemedText style={styles.checkText}>Maal wapas aa gaya, stock me wapas daalo</ThemedText>
          </Pressable>
          <PrimaryButton danger title="Reject" icon="close" onPress={() => onSubmit(restock)} loading={busy} disabled={busy} />
          <BottomInsetSpacer />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  content: { padding: 16, paddingBottom: 40 },
  card: { padding: 14, marginBottom: 12 },
  lineCard: { padding: 12, marginBottom: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text, flexShrink: 1 },
  meta: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 3 },
  amountLine: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text, marginTop: 6 },
  noteField: { marginTop: 12 },
  sectionLabel: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.textMuted, marginTop: 10, marginBottom: 6 },
  fieldError: { fontSize: FontSize.small, color: Colors.light.danger, marginBottom: 6 },
  hint: { fontSize: FontSize.small, color: Colors.light.textMuted, marginVertical: 10, },
  empty: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center', marginVertical: 12 },
  emptyBox: { alignItems: 'center', marginTop: 40, gap: 6 },
  errorText: { fontSize: FontSize.body, color: Colors.light.danger, textAlign: 'center', marginTop: 32, paddingHorizontal: 16 },
  totalsRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  totalTile: { flex: 1, backgroundColor: Colors.light.card, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.light.border, padding: 12 },
  totalLabel: { fontSize: FontSize.small, color: Colors.light.textMuted },
  totalValue: { fontSize: FontSize.heading, fontWeight: '800', marginTop: 2 },
  filterRow: { gap: 8, paddingBottom: 12 },
  reasonWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  filterChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radius.sm, backgroundColor: Colors.light.lightGray, borderWidth: 1, borderColor: Colors.light.border },
  filterChipOn: { backgroundColor: Colors.light.primaryLight, borderColor: Colors.light.primary },
  filterChipText: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted },
  filterChipTextOn: { color: Colors.light.primaryDark },
  selectBox: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1, borderColor: Colors.light.border, borderRadius: Radius.md, padding: 12, backgroundColor: Colors.light.card, marginBottom: 6,
  },
  selectBoxError: { borderColor: Colors.light.dangerBorder },
  selectText: { fontSize: FontSize.body, color: Colors.light.text, fontWeight: '600' },
  selectPlaceholder: { fontSize: FontSize.body, color: Colors.light.placeholder },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  addBtnText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.primary },
  qtyRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  sheetOverlay: { flex: 1, backgroundColor: Colors.light.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: Colors.light.card, borderTopLeftRadius: Radius.md, borderTopRightRadius: Radius.md, padding: 18, gap: 8 },
  sheetTitle: { fontSize: FontSize.heading, fontWeight: '800', color: Colors.light.text, marginBottom: 4 },
  searchInput: {
    borderWidth: 1, borderColor: Colors.light.border, borderRadius: Radius.sm, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: FontSize.body, color: Colors.light.text, backgroundColor: Colors.light.surface,
  },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.light.lightGray },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  checkText: { fontSize: FontSize.body, color: Colors.light.text, flex: 1 },
});
